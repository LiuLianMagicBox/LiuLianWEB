const express = require('express');
const { AppError, InputError } = require('../errors');
const { requireAdmin } = require('../middleware/admin_auth');

const ZONES_URL = 'https://api.cloudflare.com/client/v4/zones?status=active&per_page=50';

async function listZones(token, fetchImpl) {
  if (!token) throw new AppError('伺服器尚未設定 CF_API_TOKEN。', 503, 'CF_NOT_CONFIGURED');

  const zones = [];
  for (let page = 1; ; page += 1) {
    const url = page === 1 ? ZONES_URL : `${ZONES_URL}&page=${page}`;
    let response;
    let data;
    try {
      response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      data = await response.json();
    } catch (error) {
      if (error.name === 'TimeoutError') {
        throw new AppError('Cloudflare 回應逾時。', 504, 'CF_TIMEOUT');
      }
      if (error instanceof SyntaxError) {
        throw new AppError('Cloudflare 傳回無效嘅網域清單。', 502, 'CF_INVALID_RESPONSE');
      }
      throw new AppError('未能連接 Cloudflare API。', 502, 'CF_NETWORK_ERROR');
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError('Cloudflare 拒絕存取。請檢查 API Token 同網域讀取權限。', 502, 'CF_ACCESS_DENIED');
    }
    if (!response.ok || data?.success === false) {
      throw new AppError('Cloudflare API 未能提供網域清單。', 502, 'CF_UPSTREAM_ERROR');
    }
    if (data?.success !== true || !Array.isArray(data.result) || data.result.some(zone =>
      typeof zone?.id !== 'string' || !zone.id || typeof zone.name !== 'string' || !zone.name)) {
      throw new AppError('Cloudflare 傳回無效嘅網域清單。', 502, 'CF_INVALID_RESPONSE');
    }

    zones.push(...data.result.map(({ id, name }) => ({ id, name })));
    const totalPages = data.result_info?.total_pages;
    if (Number.isInteger(totalPages) ? page >= totalPages : data.result.length < 50) return zones;
  }
}

async function connectZone({ zoneId, domainName }) {
  // Apply DNS or Tunnel configuration here once the target settings are available.
  return { zoneId, domainName, configured: false, message: `已接收 ${domainName} 嘅連接請求。DNS 同 Tunnel 設定有待實作。` };
}

function createRouter({ env = process.env, fetchImpl = globalThis.fetch, adminAuth = requireAdmin, connect = connectZone } = {}) {
  const router = express.Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(adminAuth);

  router.get('/zones', async (_req, res, next) => {
    try {
      res.json(await listZones(env.CF_API_TOKEN?.trim(), fetchImpl));
    } catch (error) {
      next(error);
    }
  });

  router.post('/connect', async (req, res, next) => {
    try {
      const { zoneId, domainName } = req.body || {};
      if (typeof zoneId !== 'string' || !zoneId.trim() || typeof domainName !== 'string' || !domainName.trim()) {
        throw new InputError('請提供 zoneId 同 domainName。');
      }
      res.json(await connect({ zoneId: zoneId.trim(), domainName: domainName.trim() }));
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createRouter };
