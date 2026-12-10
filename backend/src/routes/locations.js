const express = require('express');
const { queryAll, queryGet, queryRun, sqlDate, sqlToday } = require('../db');
const { authenticate, requireOwnerOrTL, isTL } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();

// POST /api/locations/ping — field agent sends live GPS coordinates
router.post('/ping', authenticate, asyncHandler(async (req, res) => {
  const { latitude, longitude, accuracy, battery_level, is_on_duty } = req.body || {};

  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid latitude and longitude are required' });
  }

  const duty = is_on_duty === undefined ? 1 : is_on_duty ? 1 : 0;
  const acc = accuracy !== undefined && accuracy !== null ? Number(accuracy) : null;
  const batt = battery_level !== undefined && battery_level !== null ? Number(battery_level) : null;

  await queryRun(
    `INSERT INTO agent_locations (agent_id, latitude, longitude, accuracy, battery_level, is_on_duty)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [req.user.id, lat, lng, acc, batt, duty]
  );

  await queryRun(
    `INSERT INTO agent_live_status (agent_id, latitude, longitude, accuracy, battery_level, is_on_duty, last_ping_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(agent_id) DO UPDATE SET
       latitude = excluded.latitude,
       longitude = excluded.longitude,
       accuracy = excluded.accuracy,
       battery_level = excluded.battery_level,
       is_on_duty = excluded.is_on_duty,
       last_ping_at = CURRENT_TIMESTAMP`,
    [req.user.id, lat, lng, acc, batt, duty]
  );

  res.json({ ok: true, recorded_at: new Date().toISOString() });
}));

// POST /api/locations/duty — agent toggles duty on/off without requiring new coordinates
router.post('/duty', authenticate, asyncHandler(async (req, res) => {
  const { is_on_duty } = req.body || {};
  const duty = is_on_duty ? 1 : 0;
  await queryRun(
    `INSERT INTO agent_live_status (agent_id, is_on_duty, last_ping_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(agent_id) DO UPDATE SET
       is_on_duty = excluded.is_on_duty,
       last_ping_at = CURRENT_TIMESTAMP`,
    [req.user.id, duty]
  );

  res.json({ ok: true, is_on_duty: Boolean(duty) });
}));

// GET /api/locations/live — Owner sees all active agents; TL sees only their team's active agents
router.get('/live', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const tlClause = isTL(req.user)
    ? 'AND u.tl_id = ?'
    : (req.query.tl_id ? 'AND u.tl_id = ?' : '');
  const params = isTL(req.user)
    ? [req.user.id]
    : (req.query.tl_id ? [Number(req.query.tl_id)] : []);

  const agents = await queryAll(`
    SELECT
      u.id, u.agent_code, u.full_name, u.phone, u.assigned_zone, u.tl_id, u.is_active,
      tl.agent_code AS tl_code, tl.full_name AS tl_name,
      als.latitude, als.longitude, als.accuracy, als.battery_level, als.is_on_duty, als.last_ping_at,
      (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS visits_today,
      (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_cases
    FROM users u
    LEFT JOIN users tl ON tl.id = u.tl_id
    LEFT JOIN agent_live_status als ON als.agent_id = u.id
    WHERE u.role = 'agent' AND u.is_active = 1 ${tlClause}
    ORDER BY als.is_on_duty DESC, als.last_ping_at DESC
  `, params);

  res.json({ agents });
}));

// GET /api/locations/history/:agentId — Owner or that agent's TL gets GPS trail + visit pins
router.get('/history/:agentId', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const agentId = Number(req.params.agentId);
  if (isTL(req.user)) {
    const agent = await queryGet("SELECT id, tl_id FROM users WHERE id = ? AND role = 'agent'", [agentId]);
    if (!agent || agent.tl_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only view tracking history for your own team agents' });
    }
  }

  const dateStr = (req.query.date && String(req.query.date).trim()) || new Date().toISOString().slice(0, 10);

  const [trail, visits] = await Promise.all([
    queryAll(
      `SELECT id, latitude, longitude, accuracy, battery_level, is_on_duty, recorded_at
       FROM agent_locations
       WHERE agent_id = ? AND ${sqlDate('recorded_at')} = ${sqlDate('?')}
       ORDER BY recorded_at ASC`,
      [agentId, dateStr]
    ),
    queryAll(
      `SELECT v.id, v.case_id, v.visit_status, v.latitude, v.longitude, v.photo_path, v.collected_amount, v.receipt_no, v.remarks, v.visited_at,
              lc.loan_account_no, lc.borrower_name, lc.address
       FROM visits v
       JOIN loan_cases lc ON lc.id = v.case_id
       WHERE v.agent_id = ? AND ${sqlDate('v.visited_at')} = ${sqlDate('?')}
       ORDER BY v.visited_at ASC`,
      [agentId, dateStr]
    ),
  ]);

  res.json({ date: dateStr, trail, visits });
}));

module.exports = router;
