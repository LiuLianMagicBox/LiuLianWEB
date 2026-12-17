const test = require('node:test');
const assert = require('node:assert/strict');
const { originCheck, originMatchesHost, sameOriginRequest } = require('../src/middleware/origin_check');

function request({ method = 'POST', path = '/', headers = {} } = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    method,
    path,
    protocol: 'https',
    headers: normalized,
    get(name) {
      return normalized[name.toLowerCase()];
    },
  };
}

function response() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('origin host matching understands ports and rejects opaque origins', () => {
  assert.equal(originMatchesHost('https://portal.example.org', 'portal.example.org'), true);
  assert.equal(originMatchesHost('http://192.168.0.1:30011', '192.168.0.1:30011'), true);
  assert.equal(originMatchesHost('https://evil.example', 'portal.example.org'), false);
  assert.equal(originMatchesHost('null', 'portal.example.org'), false);
});

test('upgrades only trust the forwarded protocol from a configured reverse proxy', () => {
  const req = {
    headers: { origin: 'https://portal.example', host: 'portal.example', 'x-forwarded-proto': 'https' },
    socket: { remoteAddress: '127.0.0.1' },
  };
  assert.equal(sameOriginRequest(req), false);
  assert.equal(sameOriginRequest(req, ip => ip === '127.0.0.1'), true);
  req.headers.origin = 'http://portal.example';
  assert.equal(sameOriginRequest(req, () => true), false);
  assert.equal(sameOriginRequest(req), true);
});

test('safe methods and matching-origin writes pass through', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    let called = false;
    originCheck(request({ method, headers: { origin: 'https://evil.example' } }), response(), () => {
      called = true;
    });
    assert.equal(called, true, `${method} is safe`);
  }

  let called = false;
  originCheck(
    request({ headers: { origin: 'https://portal.example.org', host: 'portal.example.org' } }),
    response(),
    () => { called = true; },
  );
  assert.equal(called, true);
});

test('cross-site writes are rejected with 403', () => {
  for (const headers of [
    { origin: 'https://evil.example', host: 'portal.example.org' },
    { origin: 'https://portal.example.org', host: 'portal.example.org', 'sec-fetch-site': 'cross-site' },
    { origin: 'null', host: 'portal.example.org' },
    { origin: 'http://portal.example.org', host: 'portal.example.org' },
    { origin: 'https://user@portal.example.org', host: 'portal.example.org' },
    { 'sec-fetch-site': 'same-site' },
  ]) {
    const res = response();
    let called = false;
    originCheck(request({ headers }), res, () => { called = true; });
    assert.equal(called, false);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.body, { error: 'Cross-site request blocked' });
  }
});

test('requests without browser fetch metadata stay allowed', () => {
  let called = false;
  originCheck(request(), response(), () => { called = true; });
  assert.equal(called, true);
});

test('public share reads accept proxied form origins without opening other writes', () => {
  const headers = { origin: 'https://portal.example.org', host: 'internal:3000', 'sec-fetch-site': 'cross-site' };
  for (const path of ['/files/shared/list', '/files/shared/download', '/files/shared/archive', '/files/shared/archive-all']) {
    let called = false;
    originCheck(request({ path, headers }), response(), () => { called = true; });
    assert.equal(called, true, path);
  }
  for (const path of ['/files/shared/archive-all/extra', '/files/archive', '/auth/login']) {
    const res = response();
    originCheck(request({ path, headers }), res, () => assert.fail(`${path} should be blocked`));
    assert.equal(res.statusCode, 403);
  }
});
