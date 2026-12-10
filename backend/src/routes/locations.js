const express = require('express');
const { queryAll, queryRun, sqlDate, sqlToday } = require('../db');
const { authenticate, requireAdmin } = require('../middleware/auth');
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

// GET /api/locations/live — admin views live location of all active agents
router.get('/live', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const agents = await queryAll(`
    SELECT
      u.id, u.agent_code, u.full_name, u.phone, u.assigned_zone, u.is_active,
      als.latitude, als.longitude, als.accuracy, als.battery_level, als.is_on_duty, als.last_ping_at,
      (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS visits_today,
      (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_cases
    FROM users u
    LEFT JOIN agent_live_status als ON als.agent_id = u.id
    WHERE u.role = 'agent' AND u.is_active = 1
    ORDER BY als.is_on_duty DESC, als.last_ping_at DESC
  `);

  res.json({ agents });
}));

// GET /api/locations/history/:agentId — admin gets GPS trail + visit pins for a date
router.get('/history/:agentId', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const agentId = Number(req.params.agentId);
  const dateStr = (req.query.date && String(req.query.date).trim()) || new Date().toISOString().slice(0, 10);

  const trail = await queryAll(
    `SELECT id, latitude, longitude, accuracy, battery_level, is_on_duty, recorded_at
     FROM agent_locations
     WHERE agent_id = ? AND ${sqlDate('recorded_at')} = ${sqlDate('?')}
     ORDER BY recorded_at ASC`,
    [agentId, dateStr]
  );

  const visits = await queryAll(
    `SELECT v.id, v.case_id, v.visit_status, v.latitude, v.longitude, v.photo_path, v.collected_amount, v.remarks, v.visited_at,
            lc.loan_account_no, lc.borrower_name, lc.address
     FROM visits v
     JOIN loan_cases lc ON lc.id = v.case_id
     WHERE v.agent_id = ? AND ${sqlDate('v.visited_at')} = ${sqlDate('?')}
     ORDER BY v.visited_at ASC`,
    [agentId, dateStr]
  );

  res.json({ date: dateStr, trail, visits });
}));

module.exports = router;
