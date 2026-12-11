const express = require('express');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { hashPassword } = require('../utils/password');
const { authenticate, requireAdmin, requireOwnerOrTL, isOwner, isTL } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { calculateTrailKm } = require('../utils/geo');

const router = express.Router();

function getIstDateStr() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

// GET /api/agents — Owner gets all TLs + Agents; TL gets only their own team's Agents
router.get('/', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const tlFilter = isTL(req.user)
    ? 'AND u.tl_id = ?'
    : (req.query.tl_id ? 'AND u.tl_id = ?' : '');
  const agentParams = isTL(req.user)
    ? [req.user.id]
    : (req.query.tl_id ? [Number(req.query.tl_id)] : []);

  const todayIst = getIstDateStr();
  const agents = await queryAll(`
    SELECT
      u.id, u.agent_code, u.username, u.full_name, u.phone, u.email, u.role,
      u.assigned_zone, u.tl_id, u.monthly_target, u.is_active, u.created_at,
      tl.agent_code AS tl_code, tl.full_name AS tl_name,
      als.latitude, als.longitude, als.accuracy, als.battery_level, als.is_on_duty, als.last_ping_at,
      (SELECT aa.punch_in_at FROM agent_attendance aa WHERE aa.agent_id = u.id AND aa.work_date = ? ORDER BY aa.id DESC LIMIT 1) AS today_punch_in,
      (SELECT aa.punch_in_photo FROM agent_attendance aa WHERE aa.agent_id = u.id AND aa.work_date = ? ORDER BY aa.id DESC LIMIT 1) AS today_selfie,
      (SELECT aa.status FROM agent_attendance aa WHERE aa.agent_id = u.id AND aa.work_date = ? ORDER BY aa.id DESC LIMIT 1) AS today_attendance_status,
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
  `, [todayIst, todayIst, todayIst, ...agentParams]);

  let tls = [];
  if (isOwner(req.user)) {
    tls = await queryAll(`
      SELECT
        u.id, u.agent_code, u.username, u.full_name, u.phone, u.email, u.role,
        u.assigned_zone, u.monthly_target, u.is_active, u.created_at,
        (SELECT COUNT(*) FROM users a WHERE a.tl_id = u.id AND a.role = 'agent') AS team_agents_count,
        (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS team_cases_count,
        (SELECT COALESCE(SUM(lc.overdue_amount), 0) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS team_overdue_total,
        (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS team_collected_amount,
        (SELECT COUNT(*) FROM visits v JOIN users a ON a.id = v.agent_id WHERE a.tl_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS team_visits_today
      FROM users u
      WHERE u.role = 'tl'
      ORDER BY u.created_at DESC
    `);
  }

  res.json({ agents, tls });
}));

// GET /api/agents/:id/profile — full HRMS 360° profile for a TL or Agent
router.get('/:id/profile', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const member = await queryGet(`
    SELECT u.id, u.agent_code, u.username, u.full_name, u.phone, u.email, u.role,
           u.assigned_zone, u.tl_id, u.monthly_target, u.is_active, u.created_at,
           tl.agent_code AS tl_code, tl.full_name AS tl_name,
           als.latitude, als.longitude, als.accuracy, als.is_on_duty, als.last_ping_at
    FROM users u
    LEFT JOIN users tl ON tl.id = u.tl_id
    LEFT JOIN agent_live_status als ON als.agent_id = u.id
    WHERE u.id = ? AND u.role IN ('tl', 'agent')
  `, [id]);

  if (!member) {
    return res.status(404).json({ error: 'Employee ID not found' });
  }
  if (isTL(req.user) && (member.role !== 'agent' || member.tl_id !== req.user.id)) {
    return res.status(403).json({ error: 'You can only view profiles of agents in your team' });
  }

  const todayIst = getIstDateStr();

  if (member.role === 'tl') {
    const teamMembers = await queryAll(`
      SELECT u.id, u.agent_code, u.username, u.full_name, u.phone, u.assigned_zone, u.monthly_target, u.is_active,
             als.is_on_duty, als.last_ping_at,
             (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS assigned_cases_count,
             (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS total_collected_amount,
             (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS visits_today_count,
             (SELECT aa.punch_in_photo FROM agent_attendance aa WHERE aa.agent_id = u.id AND aa.work_date = ? ORDER BY aa.id DESC LIMIT 1) AS today_selfie
      FROM users u
      LEFT JOIN agent_live_status als ON als.agent_id = u.id
      WHERE u.tl_id = ? AND u.role = 'agent'
      ORDER BY u.full_name ASC
    `, [todayIst, id]);

    const cases = await queryAll(`
      SELECT lc.*, u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name
      FROM loan_cases lc
      LEFT JOIN users u ON u.id = lc.assigned_agent_id
      WHERE lc.assigned_tl_id = ? OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = ?)
      ORDER BY lc.overdue_amount DESC
      LIMIT 30
    `, [id, id]);

    const visits = await queryAll(`
      SELECT v.*, lc.loan_account_no, lc.borrower_name, u.agent_code, u.full_name AS agent_name
      FROM visits v
      JOIN loan_cases lc ON lc.id = v.case_id
      JOIN users u ON u.id = v.agent_id
      WHERE u.tl_id = ?
      ORDER BY v.visited_at DESC
      LIMIT 20
    `, [id]);

    const attendance = await queryAll(`
      SELECT aa.*, u.agent_code, u.full_name AS agent_name,
             (SELECT COUNT(*) FROM visits v WHERE v.agent_id = aa.agent_id AND ${sqlDate('v.visited_at')} = ${sqlDate('aa.work_date')}) AS visits_count
      FROM agent_attendance aa
      JOIN users u ON u.id = aa.agent_id
      WHERE u.tl_id = ?
      ORDER BY aa.work_date DESC, aa.punch_in_at DESC
      LIMIT 20
    `, [id]);

    const attWithKm = await Promise.all(
      attendance.map(async (r) => {
        const trail = await queryAll(
          `SELECT latitude, longitude FROM agent_locations WHERE agent_id = ? AND ${sqlDate('recorded_at')} = ${sqlDate('?')} ORDER BY recorded_at ASC`,
          [r.agent_id, r.work_date]
        );
        return { ...r, distance_km: calculateTrailKm(trail) };
      })
    );

    const kpiRow = await queryGet(`
      SELECT COUNT(*) AS team_cases_count,
             COALESCE(SUM(overdue_amount), 0) AS team_overdue_total,
             COALESCE(SUM(total_collected), 0) AS team_collected_amount,
             SUM(CASE WHEN NULLIF(ptp_date, '') IS NOT NULL AND ${sqlDate("NULLIF(ptp_date, '')")} < ? AND status NOT IN ('Collected', 'Closed') THEN 1 ELSE 0 END) AS broken_ptp_count
      FROM loan_cases
      WHERE assigned_tl_id = ? OR assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = ?)
    `, [todayIst, id, id]);

    return res.json({
      member,
      stats: {
        team_agents_count: teamMembers.length,
        team_cases_count: kpiRow?.team_cases_count || 0,
        team_overdue_total: kpiRow?.team_overdue_total || 0,
        team_collected_amount: kpiRow?.team_collected_amount || 0,
        broken_ptp_count: kpiRow?.broken_ptp_count || 0,
        team_visits_today: teamMembers.reduce((s, a) => s + Number(a.visits_today_count || 0), 0),
        team_present_today: teamMembers.filter((a) => Boolean(a.today_selfie)).length,
      },
      team_members: teamMembers,
      cases,
      visits,
      attendance: attWithKm,
    });
  }

  // Agent 360° profile
  const kpiRow = await queryGet(`
    SELECT COUNT(*) AS assigned_cases,
           COALESCE(SUM(overdue_amount), 0) AS total_overdue,
           COALESCE(SUM(total_collected), 0) AS total_collected,
           SUM(CASE WHEN NULLIF(ptp_date, '') IS NOT NULL AND ${sqlDate("NULLIF(ptp_date, '')")} < ? AND status NOT IN ('Collected', 'Closed') THEN 1 ELSE 0 END) AS broken_ptp_count
    FROM loan_cases
    WHERE assigned_agent_id = ?
  `, [todayIst, id]);

  const visitStats = await queryGet(`
    SELECT COUNT(*) AS total_visits,
           SUM(CASE WHEN ${sqlDate('visited_at')} = ${sqlToday()} THEN 1 ELSE 0 END) AS visits_today
    FROM visits
    WHERE agent_id = ?
  `, [id]);

  const cases = await queryAll(`
    SELECT * FROM loan_cases
    WHERE assigned_agent_id = ?
    ORDER BY overdue_amount DESC
    LIMIT 30
  `, [id]);

  const visits = await queryAll(`
    SELECT v.*, lc.loan_account_no, lc.borrower_name
    FROM visits v
    JOIN loan_cases lc ON lc.id = v.case_id
    WHERE v.agent_id = ?
    ORDER BY v.visited_at DESC
    LIMIT 20
  `, [id]);

  const attendance = await queryAll(`
    SELECT aa.*,
           (SELECT COUNT(*) FROM visits v WHERE v.agent_id = aa.agent_id AND ${sqlDate('v.visited_at')} = ${sqlDate('aa.work_date')}) AS visits_count
    FROM agent_attendance aa
    WHERE aa.agent_id = ?
    ORDER BY aa.work_date DESC, aa.punch_in_at DESC
    LIMIT 14
  `, [id]);

  const attWithKm = await Promise.all(
    attendance.map(async (r) => {
      const trail = await queryAll(
        `SELECT latitude, longitude FROM agent_locations WHERE agent_id = ? AND ${sqlDate('recorded_at')} = ${sqlDate('?')} ORDER BY recorded_at ASC`,
        [r.agent_id, r.work_date]
      );
      return { ...r, distance_km: calculateTrailKm(trail), gps_pings_count: trail.length };
    })
  );

  const todayAtt = attWithKm.find((a) => a.work_date === todayIst) || null;

  res.json({
    member,
    stats: {
      assigned_cases: kpiRow?.assigned_cases || 0,
      total_overdue: kpiRow?.total_overdue || 0,
      total_collected: kpiRow?.total_collected || 0,
      broken_ptp_count: kpiRow?.broken_ptp_count || 0,
      visits_total: visitStats?.total_visits || 0,
      visits_today: visitStats?.visits_today || 0,
      attendance_days: attWithKm.length,
      today_attendance: todayAtt,
    },
    team_members: [],
    cases,
    visits,
    attendance: attWithKm,
  });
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
