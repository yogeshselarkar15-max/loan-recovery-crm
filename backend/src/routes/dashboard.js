const express = require('express');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { hashPassword } = require('../utils/password');
const { authenticate, requireAdmin, requireOwnerOrTL, isTL, isOwner } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();

// GET /api/dashboard/summary — Owner sees company-wide LOS stats; TL sees own team stats
router.get('/summary', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const tlMode = isTL(req.user);
  const tlId = req.user.id;

  const caseScopeWhere = tlMode
    ? 'WHERE (assigned_tl_id = ? OR assigned_agent_id IN (SELECT id FROM users WHERE tl_id = ?))'
    : '';
  const caseScopeAnd = tlMode
    ? 'AND (lc.assigned_tl_id = ? OR lc.assigned_agent_id IN (SELECT id FROM users WHERE tl_id = ?))'
    : '';
  const caseParams = tlMode ? [tlId, tlId] : [];

  const agentScopeWhere = tlMode ? "role = 'agent' AND is_active = 1 AND tl_id = ?" : "role = 'agent' AND is_active = 1";
  const agentParams = tlMode ? [tlId] : [];

  const visitScopeWhere = tlMode
    ? `AND agent_id IN (SELECT id FROM users WHERE tl_id = ?)`
    : '';
  const visitParams = tlMode ? [tlId] : [];

  const ptpDateSql = sqlDate("NULLIF(ptp_date, '')");

  const istToday = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const kpis = await queryGet(`
    SELECT
      (SELECT COUNT(*) FROM loan_cases ${caseScopeWhere}) AS total_cases,
      (SELECT COUNT(*) FROM loan_cases ${caseScopeWhere ? `${caseScopeWhere} AND` : 'WHERE'} assigned_agent_id IS NULL) AS unassigned_cases,
      (SELECT COALESCE(SUM(overdue_amount), 0) FROM loan_cases ${caseScopeWhere}) AS total_overdue,
      (SELECT COALESCE(SUM(total_collected), 0) FROM loan_cases ${caseScopeWhere}) AS total_collected,
      (SELECT COALESCE(SUM(total_outstanding), 0) FROM loan_cases ${caseScopeWhere}) AS total_outstanding,
      (SELECT COUNT(*) FROM users WHERE ${agentScopeWhere}) AS active_agents,
      (SELECT COUNT(*) FROM agent_live_status als JOIN users u ON u.id = als.agent_id WHERE u.is_active = 1 AND als.is_on_duty = 1 ${tlMode ? 'AND u.tl_id = ?' : ''}) AS on_duty_agents,
      (SELECT COUNT(*) FROM agent_attendance aa JOIN users u ON u.id = aa.agent_id WHERE aa.work_date = ? ${tlMode ? 'AND u.tl_id = ?' : ''}) AS attendance_today_count,
      (SELECT COUNT(*) FROM visits WHERE ${sqlDate('visited_at')} = ${sqlToday()} ${visitScopeWhere}) AS visits_today,
      (SELECT COALESCE(SUM(collected_amount), 0) FROM visits WHERE ${sqlDate('visited_at')} = ${sqlToday()} ${visitScopeWhere}) AS collected_today,
      (SELECT COUNT(*) FROM loan_cases ${caseScopeWhere ? `${caseScopeWhere} AND` : 'WHERE'} NULLIF(ptp_date, '') IS NOT NULL AND ${ptpDateSql} = ${sqlToday()} AND status NOT IN ('Collected', 'Closed')) AS ptp_due_today,
      (SELECT COUNT(*) FROM loan_cases ${caseScopeWhere ? `${caseScopeWhere} AND` : 'WHERE'} NULLIF(ptp_date, '') IS NOT NULL AND ${ptpDateSql} < ${sqlToday()} AND status NOT IN ('Collected', 'Closed')) AS ptp_overdue,
      (SELECT COUNT(*) FROM loan_cases ${caseScopeWhere ? `${caseScopeWhere} AND` : 'WHERE'} settlement_status = 'Proposed') AS pending_settlements
  `, [
    ...caseParams,
    ...caseParams,
    ...caseParams,
    ...caseParams,
    ...caseParams,
    ...agentParams,
    ...agentParams,
    istToday,
    ...agentParams,
    ...visitParams,
    ...visitParams,
    ...caseParams,
    ...caseParams,
    ...caseParams,
  ]);

  const [byBank, byBucket, byStatus, ptpQueue, recentVisits, teamPerformance] = await Promise.all([
    queryAll(`
      SELECT COALESCE(NULLIF(bank_nbfc, ''), 'Unspecified') AS label,
             COUNT(*) AS count,
             COALESCE(SUM(overdue_amount), 0) AS overdue,
             COALESCE(SUM(total_collected), 0) AS collected
      FROM loan_cases
      ${caseScopeWhere}
      GROUP BY label
      ORDER BY count DESC
    `, caseParams),
    queryAll(`
      SELECT COALESCE(NULLIF(bucket_dpd, ''), 'Unspecified') AS label,
             COUNT(*) AS count,
             COALESCE(SUM(overdue_amount), 0) AS overdue,
             COALESCE(SUM(total_collected), 0) AS collected
      FROM loan_cases
      ${caseScopeWhere}
      GROUP BY label
      ORDER BY count DESC
    `, caseParams),
    queryAll(`
      SELECT status AS label, COUNT(*) AS count, COALESCE(SUM(overdue_amount), 0) AS overdue
      FROM loan_cases
      ${caseScopeWhere}
      GROUP BY status
      ORDER BY count DESC
    `, caseParams),
    queryAll(`
      SELECT lc.id, lc.loan_account_no, lc.borrower_name, lc.phone, lc.ptp_date, lc.ptp_amount, lc.overdue_amount, lc.status,
             u.agent_code, u.full_name AS agent_name
      FROM loan_cases lc
      LEFT JOIN users u ON u.id = lc.assigned_agent_id
      WHERE NULLIF(lc.ptp_date, '') IS NOT NULL AND lc.status NOT IN ('Collected', 'Closed') ${caseScopeAnd}
      ORDER BY ${sqlDate("NULLIF(lc.ptp_date, '')")} ASC
      LIMIT 20
    `, caseParams),
    queryAll(`
      SELECT v.id, v.case_id, v.visit_status, v.collected_amount, v.receipt_no, v.photo_path, v.latitude, v.longitude, v.visited_at, v.remarks,
             lc.loan_account_no, lc.borrower_name, u.agent_code, u.full_name AS agent_name
      FROM visits v
      JOIN loan_cases lc ON lc.id = v.case_id
      JOIN users u ON u.id = v.agent_id
      ${tlMode ? 'WHERE (u.tl_id = ? OR lc.assigned_tl_id = ?)' : ''}
      ORDER BY v.visited_at DESC
      LIMIT 10
    `, caseParams),
    isOwner(req.user)
      ? queryAll(`
          SELECT u.id, u.agent_code, u.full_name, u.assigned_zone, u.monthly_target,
                 (SELECT COUNT(*) FROM users a WHERE a.tl_id = u.id AND a.role = 'agent') AS agents_count,
                 (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS cases_count,
                 (SELECT COALESCE(SUM(lc.overdue_amount), 0) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS overdue,
                 (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_tl_id = u.id OR lc.assigned_agent_id IN (SELECT id FROM users a WHERE a.tl_id = u.id)) AS collected
          FROM users u
          WHERE u.role = 'tl' AND u.is_active = 1
          ORDER BY collected DESC
        `)
      : queryAll(`
          SELECT u.id, u.agent_code, u.full_name, u.assigned_zone, u.monthly_target,
                 (SELECT COUNT(*) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS cases_count,
                 (SELECT COALESCE(SUM(lc.overdue_amount), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS overdue,
                 (SELECT COALESCE(SUM(lc.total_collected), 0) FROM loan_cases lc WHERE lc.assigned_agent_id = u.id) AS collected,
                 (SELECT COUNT(*) FROM visits v WHERE v.agent_id = u.id AND ${sqlDate('v.visited_at')} = ${sqlToday()}) AS visits_today
          FROM users u
          WHERE u.role = 'agent' AND u.tl_id = ? AND u.is_active = 1
          ORDER BY collected DESC
        `, [tlId]),
  ]);

  res.json({ kpis, byBank, byBucket, byStatus, ptpQueue, recentVisits, teamPerformance });
}));

// POST /api/dashboard/demo-seed — Owner-only demo loader with TLs, Agents & Cases
router.post('/demo-seed', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const demoTLs = [
    { code: 'TL001', username: 'tl.north', name: 'Rohan Sharma (TL)', phone: '9811100001', zone: 'South Zone, North Zone', target: 500000 },
    { code: 'TL002', username: 'tl.east', name: 'Anjali Deshmukh (TL)', phone: '9811100002', zone: 'East Zone', target: 400000 },
  ];

  const tlIds = [];
  for (const t of demoTLs) {
    let row = await queryGet('SELECT id FROM users WHERE agent_code = ?', [t.code]);
    if (!row) {
      const info = await queryInsert(
        `INSERT INTO users (agent_code, username, password_hash, full_name, phone, role, assigned_zone, monthly_target, is_active)
         VALUES (?, ?, ?, ?, ?, 'tl', ?, ?, 1)`,
        [t.code, t.username, hashPassword('Tl@12345'), t.name, t.phone, t.zone, t.target]
      );
      row = { id: info.lastInsertRowid };
    }
    tlIds.push(row.id);
  }

  const demoAgents = [
    { code: 'AG001', username: 'vikram', name: 'Vikram Singh', phone: '9810011223', zone: 'South Zone, Gurugram', lat: 28.4595, lng: 77.0266, tl_id: tlIds[0], target: 250000 },
    { code: 'AG002', username: 'rahul', name: 'Rahul Verma', phone: '9820044556', zone: 'North Zone, Rohini', lat: 28.7041, lng: 77.1025, tl_id: tlIds[0], target: 200000 },
    { code: 'AG003', username: 'priya', name: 'Priya Nair', phone: '9830077889', zone: 'East Zone, Noida', lat: 28.5355, lng: 77.3910, tl_id: tlIds[1], target: 250000 },
  ];

  const agentIds = [];
  for (const a of demoAgents) {
    let row = await queryGet('SELECT id FROM users WHERE agent_code = ?', [a.code]);
    if (!row) {
      const info = await queryInsert(
        `INSERT INTO users (agent_code, username, password_hash, full_name, phone, role, assigned_zone, tl_id, monthly_target, is_active)
         VALUES (?, ?, ?, ?, ?, 'agent', ?, ?, ?, 1)`,
        [a.code, a.username, hashPassword('Agent@123'), a.name, a.phone, a.zone, a.tl_id, a.target]
      );
      row = { id: info.lastInsertRowid };
    }
    agentIds.push({ ...a, id: row.id });

    await queryRun(
      `INSERT INTO agent_live_status (agent_id, latitude, longitude, accuracy, battery_level, is_on_duty, last_ping_at)
       VALUES (?, ?, ?, 12, 84, 1, CURRENT_TIMESTAMP)
       ON CONFLICT(agent_id) DO NOTHING`,
      [row.id, a.lat, a.lng]
    );

    const existingLocs = await queryGet('SELECT COUNT(*) AS c FROM agent_locations WHERE agent_id = ?', [row.id]);
    if (existingLocs.c === 0) {
      await queryRun('INSERT INTO agent_locations (agent_id, latitude, longitude, accuracy, battery_level, is_on_duty) VALUES (?, ?, ?, 15, 90, 1)', [row.id, a.lat - 0.012, a.lng - 0.014]);
      await queryRun('INSERT INTO agent_locations (agent_id, latitude, longitude, accuracy, battery_level, is_on_duty) VALUES (?, ?, ?, 10, 86, 1)', [row.id, a.lat - 0.005, a.lng - 0.006]);
      await queryRun('INSERT INTO agent_locations (agent_id, latitude, longitude, accuracy, battery_level, is_on_duty) VALUES (?, ?, ?, 12, 84, 1)', [row.id, a.lat, a.lng]);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const demoCases = [
    ['LN-HDFC-401', 'Suresh Yadav', '9876500111', 'Sector 14, Gurugram', 'Gurugram', '122001', 'South Zone', 'HDFC Bank', 'Personal Loan', '31-60', 48, 14500, 29000, 210000, 'Assigned', tlIds[0], agentIds[0].id, null, null],
    ['LN-HDFC-402', 'Meena Devi', '9876500222', 'DLF Phase 3, Gurugram', 'Gurugram', '122002', 'South Zone', 'HDFC Bank', 'Business Loan', '61-90', 72, 22000, 66000, 480000, 'PTP', tlIds[0], agentIds[0].id, today, 22000],
    ['LN-BAJAJ-501', 'Amitabh Joshi', '9876500333', 'Sector 7, Rohini', 'New Delhi', '110085', 'North Zone', 'Bajaj Finance', 'Two Wheeler Loan', '1-30', 22, 4800, 4800, 38000, 'Assigned', tlIds[0], agentIds[1].id, null, null],
    ['LN-ICICI-601', 'Kavita Sharma', '9876500444', 'Sector 62, Noida', 'Noida', '201309', 'East Zone', 'ICICI Bank', 'Auto Loan', '90+', 110, 18900, 75600, 520000, 'Assigned', tlIds[1], agentIds[2].id, null, null],
    ['LN-KOTAK-701', 'Rajesh Gupta', '9876500555', 'Sector 18, Noida', 'Noida', '201301', 'East Zone', 'Kotak Mahindra', 'Personal Loan', '31-60', 52, 9500, 19000, 145000, 'Assigned', tlIds[1], null, null, null],
    ['LN-TATA-801', 'Deepak Malhotra', '9876500666', 'Pitampura, Delhi', 'New Delhi', '110034', 'North Zone', 'Tata Capital', 'Consumer Durable', '61-90', 81, 6200, 18600, 62000, 'New', null, null, null, null],
  ];

  let added = 0;
  for (const c of demoCases) {
    const exists = await queryGet('SELECT id FROM loan_cases WHERE loan_account_no = ?', [c[0]]);
    if (!exists) {
      await queryRun(
        `INSERT INTO loan_cases (
          loan_account_no, borrower_name, phone, address, city, pincode, area_zone, bank_nbfc,
          product_type, bucket_dpd, dpd_days, emi_amount, overdue_amount, total_outstanding,
          status, assigned_tl_id, assigned_agent_id, ptp_date, ptp_amount, batch_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Demo Batch')`,
        c
      );
      added++;
    }
  }

  res.json({
    message: `Demo data ready (${added} cases, 2 TLs with password Tl@12345, 3 Agents with password Agent@123)`,
  });
}));

module.exports = router;
