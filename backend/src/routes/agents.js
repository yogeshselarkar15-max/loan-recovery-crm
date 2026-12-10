const express = require('express');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { hashPassword } = require('../utils/password');
const { authenticate, requireAdmin, requireOwnerOrTL, isOwner, isTL } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();

// GET /api/agents — Owner gets all TLs + Agents; TL gets only their own team's Agents
router.get('/', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const tlFilter = isTL(req.user)
    ? 'AND u.tl_id = ?'
    : (req.query.tl_id ? 'AND u.tl_id = ?' : '');
  const agentParams = isTL(req.user)
    ? [req.user.id]
    : (req.query.tl_id ? [Number(req.query.tl_id)] : []);

  const agents = await queryAll(`
    SELECT
      u.id, u.agent_code, u.username, u.full_name, u.phone, u.email, u.role,
      u.assigned_zone, u.tl_id, u.monthly_target, u.is_active, u.created_at,
      tl.agent_code AS tl_code, tl.full_name AS tl_name,
      als.latitude, als.longitude, als.accuracy, als.battery_level, als.is_on_duty, als.last_ping_at,
      (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_cases_count,
      (SELECT COALESCE(SUM(lc.overdue_amount), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_overdue_total,
      (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS total_collected_amount,
      (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS visits_today_count,
      (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id) AS total_visits_count
    FROM users u
    LEFT JOIN users tl ON tl.id = u.tl_id
    LEFT JOIN agent_live_status als ON als.agent_id = u.id
    WHERE u.role = 'agent' ${tlFilter}
    ORDER BY u.created_at DESC
  `, agentParams);

  let tls = [];
  if (isOwner(req.user)) {
    tls = await queryAll(`
      SELECT
        u.id, u.agent_code, u.username, u.full_name, u.phone, u.email, u.role,
        u.assigned_zone, u.monthly_target, u.is_active, u.created_at,
        (SELECT COUNT(*) FROM users a WHERE a.tl_id = u.id AND a.role = 'agent') AS team_agents_count,
        (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS team_cases_count,
        (SELECT COALESCE(SUM(lc.overdue_amount), 0) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS team_overdue_total,
        (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS team_collected_amount
      FROM users u
      WHERE u.role = 'tl'
      ORDER BY u.created_at DESC
    `);
  }

  res.json({ agents, tls });
}));

// POST /api/agents — Owner creates TL or Agent; TL creates Agent under themselves only
router.post('/', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const { agent_code, username, password, full_name, phone, email, assigned_zone, role, tl_id, monthly_target } = req.body || {};

  if (!full_name || !username || !password) {
    return res.status(400).json({ error: 'Full name, username, and password are required' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  let targetRole = role ? String(role).trim().toLowerCase() : 'agent';
  if (isTL(req.user)) {
    if (targetRole !== 'agent') {
      return res.status(403).json({ error: 'Team Leaders can only create Agent accounts under their own team' });
    }
  } else if (!['tl', 'agent', 'owner'].includes(targetRole)) {
    return res.status(400).json({ error: 'Invalid role. Must be owner, tl, or agent.' });
  }

  let targetTlId = null;
  if (targetRole === 'agent') {
    if (isTL(req.user)) {
      targetTlId = req.user.id;
    } else if (tl_id) {
      const tlUser = await queryGet("SELECT id FROM users WHERE id = ? AND role = 'tl'", [Number(tl_id)]);
      if (!tlUser) return res.status(400).json({ error: 'Selected Team Leader not found' });
      targetTlId = tlUser.id;
    }
  }

  const cleanUsername = String(username).trim();
  const cleanCode = String(agent_code || cleanUsername).trim().toUpperCase();

  const existing = await queryGet(
    'SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(agent_code) = LOWER(?)',
    [cleanUsername, cleanCode]
  );
  if (existing) {
    return res.status(409).json({ error: 'An account with that username or ID code already exists' });
  }

  const info = await queryInsert(
    `INSERT INTO users (agent_code, username, password_hash, full_name, phone, email, role, assigned_zone, tl_id, monthly_target, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      cleanCode,
      cleanUsername,
      hashPassword(password),
      String(full_name).trim(),
      String(phone || '').trim(),
      String(email || '').trim(),
      targetRole,
      String(assigned_zone || '').trim(),
      targetTlId,
      Number(monthly_target) || 0,
    ]
  );

  const created = await queryGet(
    'SELECT id, agent_code, username, full_name, phone, email, role, assigned_zone, tl_id, monthly_target, is_active, created_at FROM users WHERE id = ?',
    [info.lastInsertRowid]
  );

  res.status(201).json({ agent: created, user: created });
}));

// PATCH /api/agents/:id — Owner edits any TL/Agent; TL edits only Agents in their own team
router.patch('/:id', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet("SELECT * FROM users WHERE id = ? AND role IN ('tl', 'agent')", [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Team member not found' });
  }

  if (isTL(req.user) && (existing.role !== 'agent' || existing.tl_id !== req.user.id)) {
    return res.status(403).json({ error: 'You can only manage Agents assigned to your team' });
  }

  const { full_name, phone, email, assigned_zone, is_active, new_password, agent_code, tl_id, monthly_target } = req.body || {};

  const nextCode = agent_code !== undefined ? String(agent_code).trim().toUpperCase() : existing.agent_code;
  if (nextCode !== existing.agent_code) {
    const dup = await queryGet('SELECT id FROM users WHERE LOWER(agent_code) = LOWER(?) AND id != ?', [nextCode, id]);
    if (dup) return res.status(409).json({ error: 'ID code already in use' });
  }

  let nextTlId = existing.tl_id;
  if (isOwner(req.user) && existing.role === 'agent' && tl_id !== undefined) {
    if (tl_id) {
      const tlUser = await queryGet("SELECT id FROM users WHERE id = ? AND role = 'tl'", [Number(tl_id)]);
      if (!tlUser) return res.status(400).json({ error: 'Team Leader not found' });
      nextTlId = tlUser.id;
    } else {
      nextTlId = null;
    }
  }

  const nextHash = new_password && String(new_password).length >= 6
    ? hashPassword(new_password)
    : existing.password_hash;

  await queryRun(
    `UPDATE users
     SET agent_code = ?, full_name = ?, phone = ?, email = ?, assigned_zone = ?, tl_id = ?, monthly_target = ?, is_active = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextCode,
      full_name !== undefined ? String(full_name).trim() : existing.full_name,
      phone !== undefined ? String(phone).trim() : existing.phone,
      email !== undefined ? String(email).trim() : existing.email,
      assigned_zone !== undefined ? String(assigned_zone).trim() : existing.assigned_zone,
      nextTlId,
      monthly_target !== undefined ? (Number(monthly_target) || 0) : existing.monthly_target,
      is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
      nextHash,
      id,
    ]
  );

  const updated = await queryGet(
    'SELECT id, agent_code, username, full_name, phone, email, role, assigned_zone, tl_id, monthly_target, is_active, created_at, updated_at FROM users WHERE id = ?',
    [id]
  );

  res.json({ agent: updated, user: updated });
}));

// DELETE /api/agents/:id — Owner permanently deletes a TL or Agent ID
router.delete('/:id', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Cannot delete your own Owner account' });
  }
  const existing = await queryGet("SELECT id, agent_code, full_name, role FROM users WHERE id = ? AND role IN ('tl', 'agent')", [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Team Leader or Agent not found' });
  }

  await queryRun('DELETE FROM users WHERE id = ?', [id]);
  res.json({
    message: `${existing.role === 'tl' ? 'Team Leader' : 'Agent'} ${existing.full_name} (${existing.agent_code}) deleted permanently`,
    deletedId: id,
  });
}));

module.exports = router;
