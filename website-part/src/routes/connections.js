const express = require('express');
const { listTrustedConnections } = require('../proxy/access');
const { requireApiAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireApiAuth);

router.get('/', async (req, res) => {
  try {
    const connections = await listTrustedConnections(req.session.user.id);
    res.json({ connections });
  } catch (err) {
    console.error('[Connections] GET / error:', err);
    res.status(500).json({ error: 'Failed to fetch website connections' });
  }
});

module.exports = router;
