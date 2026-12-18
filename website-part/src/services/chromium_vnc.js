const crypto = require('node:crypto');
const { createWebSocketStream } = require('ws');
const net = require('node:net');
const path = require('node:path');
const {
  ChromiumInputError,
  assertSafeDestination,
  chromiumSessionTimeout,
  normalizeStartUrl,
  screenSize,
} = require('./chromium');
const { createUnixPolicyProxy } = require('./chromium_policy_proxy');

const VNC_CONNECTIONS_PER_USER = 2;
const HANDSHAKE_TIMEOUT_MS = 15000;
const MAX_START_URL_BYTES = 4096;
// Pings keep idle RFB streams alive through reverse proxies; a peer that misses
// one full interval is treated as gone.
const KEEPALIVE_INTERVAL_MS = 30000;

function vncDirectory(env) {
  return String(env.CHROMIUM_VNC_DIR || '').trim() || null;
}

// Counts live VNC sessions per authenticated user. Each acquire returns an
// idempotent release so every close path reclaims its slot.
function createVncLimiter(max = VNC_CONNECTIONS_PER_USER) {
  const active = new Map();
  return {
    acquire(userId) {
      const count = active.get(userId) || 0;
      if (count >= max) return null;
      active.set(userId, count + 1);
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        const remaining = active.get(userId) - 1;
        if (remaining > 0) active.set(userId, remaining);
        else active.delete(userId);
      };
    },
  };
}

async function validateStartUrl(value, env) {
  const url = normalizeStartUrl(value);
  if (Buffer.byteLength(url) > MAX_START_URL_BYTES) throw new ChromiumInputError('Start URL is too long');
  const parsed = new URL(url);
  if (parsed.username || parsed.password) throw new ChromiumInputError('Start URL must not contain credentials');
  await assertSafeDestination(url, env);
  return url;
}

function send(socket, message) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function errorMessage(error) {
  if (error instanceof ChromiumInputError) return error.message;
  // Desktop, DNS and filesystem errors can carry paths or hosts; log only the code.
  console.error('[Chromium] VNC session failed:', error?.code || error?.name || 'unknown');
  return 'VNC session failed';
}

// Text is control traffic until vnc-ready. From vnc-ready onward the socket
// carries only raw RFB bytes, and every failure closes it without text.
function bindVncSession(socket, {
  dir, env, userId, limiter, handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS, keepaliveIntervalMs = KEEPALIVE_INTERVAL_MS,
}) {
  // idle -> opening -> handshake (vnc sent) -> starting (vnc-ready) -> relay -> closed
  let state = 'idle';
  let release = null;
  let lifetime = null;
  const handshake = setTimeout(() => stop('VNC handshake timed out'), handshakeTimeoutMs);
  handshake.unref();
  let startUrl = null;
  let viewport = null;
  let pendingProxy = null;
  let desktop = null;
  let closing = null;
  let keepalive = null;

  const preReady = () => state === 'idle' || state === 'opening' || state === 'handshake';

  const close = () => {
    if (!closing) closing = (async () => {
      state = 'closed';
      clearTimeout(lifetime);
      clearTimeout(handshake);
      clearInterval(keepalive);
      release?.();
      desktop?.destroy();
      // Shutdown may interrupt the asynchronous bind/chmod. Wait for that
      // listener too; the launch path reports any startup failure.
      const proxy = await pendingProxy?.catch(() => null);
      await proxy?.close();
    })();
    return closing;
  };
  // Cleanup finishes before the browser sees the close, so a closed socket
  // implies the desktop stream and proxy socket are gone.
  const stop = message => {
    if (state === 'closed') return;
    if (message && preReady()) send(socket, { type: 'error', message });
    close().finally(() => socket.close());
  };

  const startRelay = async () => {
    if (state !== 'handshake') return stop('Unexpected VNC message');
    state = 'starting';
    const token = crypto.randomBytes(24).toString('hex');
    const socketPath = path.join(dir, 'proxy', `${token}.sock`);
    // Linux truncates overlong Unix addresses, destroying the path capability.
    if (Buffer.byteLength(socketPath) > 107) throw new Error('VNC socket path is too long');
    pendingProxy = createUnixPolicyProxy({ env, socketPath, assertDestination: assertSafeDestination });
    await pendingProxy;
    if (state !== 'starting') return;
    desktop = net.createConnection(path.join(dir, 'desktop.sock'));
    desktop.on('error', error => stop(errorMessage(error)));
    desktop.once('close', () => stop());
    desktop.once('data', () => clearTimeout(handshake));
    desktop.write(`${JSON.stringify({ url: startUrl, ...viewport, token })}\n`);

    // Both directions use Node stream backpressure. The message listener
    // remains ahead of the stream to reject text before it reaches the desktop.
    const stream = createWebSocketStream(socket);
    stream.on('error', () => stop());
    desktop.pipe(stream, { end: false });
    stream.pipe(desktop);
    state = 'relay';
    let alive = true;
    socket.on('pong', () => { alive = true; });
    keepalive = setInterval(() => {
      if (!alive) {
        close().finally(() => socket.terminate());
        return;
      }
      alive = false;
      if (socket.readyState === socket.OPEN) socket.ping();
    }, keepaliveIntervalMs);
    keepalive.unref();
  };

  const open = async message => {
    if (state !== 'idle') throw new ChromiumInputError('Chromium session is already open');
    state = 'opening';
    release = limiter.acquire(userId);
    if (!release) throw new ChromiumInputError('Too many VNC connections for this user');
    viewport = screenSize(message.size);
    startUrl = await validateStartUrl(message.url, env);
    if (state !== 'opening') return;
    state = 'handshake';
    lifetime = setTimeout(() => stop('VNC session timed out'), chromiumSessionTimeout(env));
    lifetime.unref();
    send(socket, { type: 'vnc' });
  };

  socket.on('message', (data, isBinary) => {
    if (state === 'closed') return;
    if (state === 'relay') return isBinary ? undefined : stop();
    if (isBinary) return stop('Unexpected VNC data');
    let message;
    try { message = JSON.parse(data.toString()); } catch (_) { return stop('Invalid VNC message'); }
    if (message?.type === 'open') return open(message).catch(error => stop(errorMessage(error)));
    if (message?.type === 'vnc-ready') return startRelay().catch(error => stop(errorMessage(error)));
    if (message?.type === 'close') return stop();
    stop('Unsupported VNC message');
  });
  socket.on('close', () => { close(); });
  socket.on('error', () => { close(); });
  return { close };
}

module.exports = { bindVncSession, createVncLimiter, vncDirectory };
