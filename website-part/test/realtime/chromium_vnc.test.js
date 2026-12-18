const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter, once, on } = require('node:events');
const { bindVncSession, createVncLimiter } = require('../../src/services/chromium_vnc');

const skip = process.platform === 'win32' && 'Unix sockets are unavailable on Windows';
const PUBLIC_URL = 'https://93.184.216.34/';
const SIZE = { width: 1280, height: 720 };

class FakeSocket extends EventEmitter {
  OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  texts = [];
  binaries = [];
  pings = 0;
  terminated = false;
  answerPings = false;

  send(data, options, callback) {
    if (typeof options === 'function') callback = options;
    if (Buffer.isBuffer(data)) this.binaries.push(data);
    else this.texts.push(JSON.parse(data));
    callback?.();
  }
  ping() {
    this.pings++;
    if (this.answerPings) setImmediate(() => this.emit('pong'));
  }
  pause() {}
  resume() {}
  close() { this.end(); }
  terminate() { this.terminated = true; this.end(); }
  end() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close');
  }
  receive(message) { this.emit('message', Buffer.from(JSON.stringify(message)), false); }
}

async function until(check) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('condition not reached');
}

// Stands in for the desktop: accepts one connection per session and reports the
// JSON handshake line that the server writes first.
async function listenDesktop(dir) {
  const events = new EventEmitter();
  const connections = new Set();
  const server = net.createServer(connection => {
    connections.add(connection);
    connection.once('close', () => connections.delete(connection));
    connection.on('error', () => {});
    let head = '';
    const onData = chunk => {
      head += chunk.toString('utf8');
      const end = head.indexOf('\n');
      if (end < 0) return;
      connection.off('data', onData);
      events.emit('session', { request: JSON.parse(head.slice(0, end)), connection });
    };
    connection.on('data', onData);
  });
  server.listen(path.join(dir, 'desktop.sock'));
  await once(server, 'listening');
  const sessions = on(events, 'session');
  return {
    async nextSession() { return (await sessions.next()).value[0]; },
    async close() {
      await sessions.return();
      for (const connection of connections) connection.destroy();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

async function withVnc(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vnc-'));
  fs.mkdirSync(path.join(dir, 'proxy'), { mode: 0o711 });
  const desktop = await listenDesktop(dir);
  const sockets = [];
  const session = ({ limiter = createVncLimiter(), options = {} } = {}) => {
    const socket = new FakeSocket();
    sockets.push(socket);
    bindVncSession(socket, { dir, env: {}, userId: 'user-a', limiter, ...options });
    return socket;
  };
  try {
    await run({ dir, desktop, session });
  } finally {
    for (const socket of sockets) socket.end();
    await desktop.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function openHandshake(socket, url = PUBLIC_URL) {
  socket.receive({ type: 'open', url, size: SIZE });
  await until(() => socket.texts.some(message => message.type === 'vnc'));
}

async function openRelay(desktop, socket, url) {
  await openHandshake(socket, url);
  socket.receive({ type: 'vnc-ready' });
  return desktop.nextSession();
}

test('relays raw RFB only after vnc-ready and ends with the desktop stream', { skip }, async () => {
  await withVnc(async ({ dir, desktop, session }) => {
    const socket = session();
    await openHandshake(socket);
    assert.deepEqual(socket.texts, [{ type: 'vnc' }]);

    socket.receive({ type: 'vnc-ready' });
    const { request, connection } = await desktop.nextSession();
    assert.equal(request.url, PUBLIC_URL);
    assert.deepEqual([request.width, request.height], [SIZE.width, SIZE.height]);
    assert.match(request.token, /^[0-9a-f]{48}$/);
    const proxyPath = path.join(dir, 'proxy', `${request.token}.sock`);
    assert.ok(fs.existsSync(proxyPath));

    connection.write('RFB 003.008\n');
    await until(() => socket.binaries.length === 1);
    assert.equal(socket.binaries[0].toString(), 'RFB 003.008\n');

    const input = once(connection, 'data');
    socket.emit('message', Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]), true);
    assert.deepEqual((await input)[0], Buffer.from([4, 1, 0, 0, 0, 0, 0, 65]));

    connection.end();
    await until(() => socket.readyState === 3);
    assert.deepEqual(socket.texts, [{ type: 'vnc' }]);
    await until(() => !fs.existsSync(proxyPath));
  });
});

test('rejects unsafe or credentialed start URLs before any desktop session', { skip }, async () => {
  await withVnc(async ({ dir, session }) => {
    for (const url of ['http://127.0.0.1/', 'https://user:secret@93.184.216.34/', PUBLIC_URL + 'x'.repeat(4096)]) {
      const socket = session();
      socket.receive({ type: 'open', url, size: SIZE });
      await until(() => socket.texts.length === 1);
      assert.equal(socket.texts[0].type, 'error');
      await until(() => socket.readyState === 3);
    }
    assert.deepEqual(fs.readdirSync(path.join(dir, 'proxy')), []);
  });
});

test('caps live sessions per user and frees a slot when one closes', { skip }, async () => {
  await withVnc(async ({ session }) => {
    const limiter = createVncLimiter();
    const first = session({ limiter });
    await openHandshake(first);
    await openHandshake(session({ limiter }));

    const rejected = session({ limiter });
    rejected.receive({ type: 'open', url: PUBLIC_URL, size: SIZE });
    await until(() => rejected.texts.length === 1);
    assert.deepEqual(rejected.texts[0], { type: 'error', message: 'Too many VNC connections for this user' });

    first.end();
    await openHandshake(session({ limiter }));
  });
});

test('cancels a handshake that never reaches vnc-ready and reclaims its slot', { skip }, async () => {
  await withVnc(async ({ session }) => {
    const limiter = createVncLimiter(1);
    const socket = session({ limiter, options: { handshakeTimeoutMs: 10 } });
    await openHandshake(socket);
    await until(() => socket.readyState === 3);
    assert.deepEqual(socket.texts.at(-1), { type: 'error', message: 'VNC handshake timed out' });

    await openHandshake(session({ limiter }));
  });
});

test('keeps each session desktop stream and proxy separate', { skip }, async () => {
  await withVnc(async ({ dir, desktop, session }) => {
    const a = session();
    const b = session();
    await openHandshake(a);
    await openHandshake(b);
    a.receive({ type: 'vnc-ready' });
    b.receive({ type: 'vnc-ready' });
    const first = await desktop.nextSession();
    const second = await desktop.nextSession();

    first.connection.write('one');
    await until(() => a.binaries.length + b.binaries.length === 1);
    const [receiver, other] = a.binaries.length === 1 ? [a, b] : [b, a];
    assert.equal(receiver.binaries[0].toString(), 'one');

    receiver.end();
    await until(() => !fs.existsSync(path.join(dir, 'proxy', `${first.request.token}.sock`)));
    assert.equal(other.readyState, 1);
    assert.ok(fs.existsSync(path.join(dir, 'proxy', `${second.request.token}.sock`)));

    second.connection.write('two');
    await until(() => other.binaries.length === 1);
    assert.equal(other.binaries[0].toString(), 'two');
    assert.equal(receiver.binaries.length, 1);
  });
});

test('closes without error text when the client sends text after vnc-ready', { skip }, async () => {
  await withVnc(async ({ desktop, session }) => {
    const socket = session();
    await openRelay(desktop, socket);
    socket.receive({ type: 'open', url: PUBLIC_URL, size: SIZE });
    await until(() => socket.readyState === 3);
    assert.deepEqual(socket.texts, [{ type: 'vnc' }]);
  });
});

test('pings an idle relay and keeps a peer that answers', { skip }, async () => {
  await withVnc(async ({ desktop, session }) => {
    const socket = session({ options: { keepaliveIntervalMs: 10 } });
    socket.answerPings = true;
    await openRelay(desktop, socket);
    await until(() => socket.pings >= 3);
    assert.equal(socket.terminated, false);
    assert.equal(socket.readyState, 1);
  });
});

test('terminates a relay whose peer misses a ping', { skip }, async () => {
  await withVnc(async ({ desktop, session }) => {
    const socket = session({ options: { keepaliveIntervalMs: 10 } });
    await openRelay(desktop, socket);
    await until(() => socket.terminated);
    assert.equal(socket.pings, 1);
    assert.deepEqual(socket.texts, [{ type: 'vnc' }]);
  });
});
