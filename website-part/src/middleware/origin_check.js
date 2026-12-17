// Defence-in-depth CSRF check for the JSON API. Session cookies already use
// `SameSite=Strict`, so a browser will not attach them to a cross-site request;
// this middleware additionally rejects state-changing requests whose Origin or
// Sec-Fetch-Site header says they started somewhere else.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function header(req, name) {
  if (typeof req.get === 'function') return req.get(name);
  const value = req.headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function originMatchesHost(origin, host, protocol) {
  if (!origin || !host) return false;
  const parsed = URL.parse(origin);
  return parsed !== null && ['http:', 'https:'].includes(parsed.protocol)
    && parsed.origin === origin && parsed.host === host.toLowerCase()
    && (!protocol || parsed.protocol === `${protocol}:`);
}

// Raw upgrade requests don't have Express's req.protocol. Only accept the
// forwarding protocol from a peer trusted by the same Express configuration.
function requestProtocol(req, trustProxy) {
  if (req.protocol) return req.protocol;
  if (req.socket?.encrypted) return 'https';
  if (trustProxy?.(req.socket.remoteAddress, 0)
    && header(req, 'x-forwarded-proto')?.split(',', 1)[0].trim() === 'https') return 'https';
  return 'http';
}

function sameOriginRequest(req, trustProxy) {
  const site = header(req, 'sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = header(req, 'origin');
  return origin === undefined || originMatchesHost(origin, header(req, 'host'), requestProtocol(req, trustProxy));
}

function originCheck(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  // Public share endpoints are read-only capability operations. Native form
  // downloads can arrive through a proxy with a different Host header; the
  // share code, not the caller's origin or session, authorizes these requests.
  if (req.method === 'POST' && /^\/files\/shared\/(?:list|download|archive|archive-all)$/.test(req.path)) {
    return next();
  }

  if (!sameOriginRequest(req)) {
    return res.status(403).json({ error: 'Cross-site request blocked' });
  }

  return next();
}

module.exports = { originCheck, originMatchesHost, requestProtocol, sameOriginRequest };
