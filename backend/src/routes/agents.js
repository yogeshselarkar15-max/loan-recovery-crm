const express = require('express');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { hashPassword } = require('../utils/password');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();

// GET /api/agents — list all field agents with live metrics
router.get('/', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const agents = await queryAll(`
    SELECT
      u.id, u.agent_code, u.username, u.full_name, u.phone, u.email, u.assigned_zone, u.is_active, u.created_at,
      als.latitude, als.longitude, als.accuracy, als.battery_level, als.is_on_duty, als.last_ping_at,
      (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_cases_count,
      (SELECT COALESCE(SUM(lc.overdue_amount), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_overdue_total,
      (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS total_collected_amount,
      (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS visits_today_count,
      (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id) AS total_visits_count
    FROM users u
    LEFT JOIN agent_live_status als ON als.agent_id = u.id
    WHERE u.role = 'agent'
    ORDER BY u.created_at DESC
  `);

  res.json({ agents });
}));

// POST /api/agents — create a new agent ID & login credentials
router.post('/', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { agent_code, username, password, full_name, phone, email, assigned_zone } = req.body || {};

  if (!full_name || !username || !password) {
    return res.status(400).json({ error: 'Full name, username, and password are required' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const cleanUsername = String(username).trim();
  const cleanCode = String(agent_code || cleanUsername).trim().toUpperCase();

  const existing = await queryGet(
    'SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(agent_code) = LOWER(?)',
    [cleanUsername, cleanCode]
  );
  if (existing) {
    return res.status(409).json({ error: 'An account with that username or Agent Code already exists' });
  }

  const info = await queryInsert(
    `INSERT INTO users (agent_code, username, password_hash, full_name, phone, email, role, assigned_zone, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 'agent', ?, 1)`,
    [
      cleanCode,
      cleanUsername,
      hashPassword(password),
      String(full_name).trim(),
      String(phone || '').trim(),
      String(email || '').trim(),
      String(assigned_zone || '').trim(),
    ]
  );

  const created = await queryGet(
    'SELECT id, agent_code, username, full_name, phone, email, role, assigned_zone, is_active, created_at FROM users WHERE id = ?',
    [info.lastInsertRowid]
  );

  res.status(201).json({ agent: created });
}));

// PATCH /api/agents/:id — update agent details, zone, active status, or reset password
router.patch('/:id', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet("SELECT * FROM users WHERE id = ? AND role = 'agent'", [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Agent not found' });
  }

  const { full_name, phone, email, assigned_zone, is_active, new_password, agent_code } = req.body || {};

  const nextCode = agent_code !== undefined ? String(agent_code).trim().toUpperCase() : existing.agent_code;
  if (nextCode !== existing.agent_code) {
    const dup = await queryGet('SELECT id FROM users WHERE LOWER(agent_code) = LOWER(?) AND id != ?', [nextCode, id]);
    if (dup) return res.status(409).json({ error: 'Agent code already in use' });
  }

  const nextHash = new_password && String(new_password).length >= 6
    ? hashPassword(new_password)
    : existing.password_hash;

  await queryRun(
    `UPDATE users
     SET agent_code = ?, full_name = ?, phone = ?, email = ?, assigned_zone = ?, is_active = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextCode,
      full_name !== undefined ? String(full_name).trim() : existing.full_name,
      phone !== undefined ? String(phone).trim() : existing.phone,
      email !== undefined ? String(email).trim() : existing.email,
      assigned_zone !== undefined ? String(assigned_zone).trim() : existing.assigned_zone,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      nextHash,
      id,
    ]
  );

  const updated = await queryGet(
    'SELECT id, agent_code, username, full_name, phone, email, role, assigned_zone, is_active, created_at, updated_at FROM users WHERE id = ?',
    [id]
  );

  res.json({ agent: updated });
}));

module.exports = router;
