const db = require('../db');

// A mounted app can also use /__upstream_root__ and executes in the portal's
// origin. Trust applies to the entire upstream origin, never just a subpath.
function isTrustedTarget(value, configured = process.env.PROXY_TRUSTED_ORIGINS) {
  if (!configured) return false;
  const target = URL.parse(value);
  if (!target || !['http:', 'https:'].includes(target.protocol) || target.username || target.password
    || target.search || target.hash) return false;
  return configured.split(',').some(entry => {
    const origin = entry.trim();
    return /^https?:\/\/[^\s/*?@#\\]+\/?$/i.test(origin) && URL.parse(origin)?.origin === target.origin;
  });
}

async function getTrustedConnection(slug, userId) {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/.test(slug)) return null;
  const access = await db.getConnectionAccessBySlug(slug, userId);
  if (access?.allowed && !isTrustedTarget(access.connection.target_url)) return null;
  return access;
}

async function listTrustedConnections(userId) {
  const rows = await db.getAccessibleConnections(userId);
  const connections = [];
  for (const { id, name, slug, description, target_url } of rows) {
    if (isTrustedTarget(target_url)) connections.push({ id, name, slug, description });
  }
  return connections;
}

module.exports = { getTrustedConnection, isTrustedTarget, listTrustedConnections };
