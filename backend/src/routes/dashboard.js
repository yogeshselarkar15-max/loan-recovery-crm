const express = require('express');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { hashPassword } = require('../utils/password');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

const router = express.Router();

// GET /api/dashboard/summary — Admin CRM analytics & segregation summary
router.get('/summary', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const ptpDateSql = sqlDate("NULLIF(ptp_date, '')");
  const kpis = await queryGet(`
    SELECT
      (SELECT COUNT(*) FROM loan_cases) AS total_cases,
      (SELECT COUNT(*) FROM loan_cases WHERE assigned_agent_id IS NULL) AS unassigned_cases,
      (SELECT COALESCE(SUM(overdue_amount), 0) FROM loan_cases) AS total_overdue,
      (SELECT COALESCE(SUM(total_collected), 0) FROM loan_cases) AS total_collected,
      (SELECT COALESCE(SUM(total_outstanding), 0) FROM loan_cases) AS total_outstanding,
      (SELECT COUNT(*) FROM users WHERE role = 'agent' AND is_active = 1) AS active_agents,
      (SELECT COUNT(*) FROM agent_live_status als JOIN users u ON u.id = als.agent_id WHERE u.is_active = 1 AND als.is_on_duty = 1) AS on_duty_agents,
      (SELECT COUNT(*) FROM visits WHERE ${sqlDate('visited_at')} = ${sqlToday()}) AS visits_today,
      (SELECT COALESCE(SUM(collected_amount), 0) FROM visits WHERE ${sqlDate('visited_at')} = ${sqlToday()}) AS collected_today,
      (SELECT COUNT(*) FROM loan_cases WHERE NULLIF(ptp_date, '') IS NOT NULL AND ${ptpDateSql} = ${sqlToday()} AND status NOT IN ('Collected', 'Closed')) AS ptp_due_today,
      (SELECT COUNT(*) FROM loan_cases WHERE NULLIF(ptp_date, '') IS NOT NULL AND ${ptpDateSql} < ${sqlToday()} AND status NOT IN ('Collected', 'Closed')) AS ptp_overdue
  `);

  const [byBank, byBucket, byStatus, ptpQueue, recentVisits] = await Promise.all([
    queryAll(`
      SELECT COALESCE(NULLIF(bank_nbfc, ''), 'Unspecified') AS label,
             COUNT(*) AS count,
             COALESCE(SUM(overdue_amount), 0) AS overdue,
             COALESCE(SUM(total_collected), 0) AS collected
      FROM loan_cases
      GROUP BY label
      ORDER BY count DESC
    `),
    queryAll(`
      SELECT COALESCE(NULLIF(bucket_dpd, ''), 'Unspecified') AS label,
             COUNT(*) AS count,
             COALESCE(SUM(overdue_amount), 0) AS overdue,
             COALESCE(SUM(total_collected), 0) AS collected
      FROM loan_cases
      GROUP BY label
      ORDER BY count DESC
    `),
    queryAll(`
      SELECT status AS label, COUNT(*) AS count, COALESCE(SUM(overdue_amount), 0) AS overdue
      FROM loan_cases
      GROUP BY status
      ORDER BY count DESC
    `),
    queryAll(`
      SELECT lc.id, lc.loan_account_no, lc.borrower_name, lc.phone, lc.ptp_date, lc.ptp_amount, lc.overdue_amount, lc.status,
             u.agent_code, u.full_name AS agent_name
      FROM loan_cases lc
      LEFT JOIN users u ON u.id = lc.assigned_agent_id
      WHERE NULLIF(lc.ptp_date, '') IS NOT NULL AND lc.status NOT IN ('Collected', 'Closed')
      ORDER BY ${sqlDate("NULLIF(lc.ptp_date, '')")} ASC
      LIMIT 20
    `),
    queryAll(`
      SELECT v.id, v.case_id, v.visit_status, v.collected_amount, v.photo_path, v.latitude, v.longitude, v.visited_at, v.remarks,
             lc.loan_account_no, lc.borrower_name, u.agent_code, u.full_name AS agent_name
      FROM visits v
      JOIN loan_cases lc ON lc.id = v.case_id
      JOIN users u ON u.id = v.agent_id
      ORDER BY v.visited_at DESC
      LIMIT 10
    `),
  ]);

  res.json({ kpis, byBank, byBucket, byStatus, ptpQueue, recentVisits });
}));

// POST /api/dashboard/demo-seed — Populate realistic sample data for instant testing
router.post('/demo-seed', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const demoAgents = [
    { code: 'AG001', username: 'vikram', name: 'Vikram Singh', phone: '9810011223', zone: 'South Zone, Gurugram', lat: 28.4595, lng: 77.0266 },
    { code: 'AG002', username: 'rahul', name: 'Rahul Verma', phone: '9820044556', zone: 'North Zone, Rohini', lat: 28.7041, lng: 77.1025 },
    { code: 'AG003', username: 'priya', name: 'Priya Nair', phone: '9830077889', zone: 'East Zone, Noida', lat: 28.5355, lng: 77.3910 },
  ];

  const agentIds = [];
  for (const a of demoAgents) {
    let row = await queryGet('SELECT id FROM users WHERE agent_code = ?', [a.code]);
    if (!row) {
      const info = await queryInsert(
        `INSERT INTO users (agent_code, username, password_hash, full_name, phone, role, assigned_zone, is_active)
         VALUES (?, ?, ?, ?, ?, 'agent', ?, 1)`,
        [a.code, a.username, hashPassword('Agent@123'), a.name, a.phone, a.zone]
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
    ['LN-HDFC-401', 'Suresh Yadav', '9876500111', 'Sector 14, Gurugram', 'Gurugram', '122001', 'South Zone', 'HDFC Bank', 'Personal Loan', '31-60', 48, 14500, 29000, 210000, 'Assigned', agentIds[0].id, null, null],
    ['LN-HDFC-402', 'Meena Devi', '9876500222', 'DLF Phase 3, Gurugram', 'Gurugram', '122002', 'South Zone', 'HDFC Bank', 'Business Loan', '61-90', 72, 22000, 66000, 480000, 'PTP', agentIds[0].id, today, 22000],
    ['LN-BAJAJ-501', 'Amitabh Joshi', '9876500333', 'Sector 7, Rohini', 'New Delhi', '110085', 'North Zone', 'Bajaj Finance', 'Two Wheeler Loan', '1-30', 22, 4800, 4800, 38000, 'Assigned', agentIds[1].id, null, null],
    ['LN-ICICI-601', 'Kavita Sharma', '9876500444', 'Sector 62, Noida', 'Noida', '201309', 'East Zone', 'ICICI Bank', 'Auto Loan', '90+', 110, 18900, 75600, 520000, 'Assigned', agentIds[2].id, null, null],
    ['LN-KOTAK-701', 'Rajesh Gupta', '9876500555', 'Sector 18, Noida', 'Noida', '201301', 'East Zone', 'Kotak Mahindra', 'Personal Loan', '31-60', 52, 9500, 19000, 145000, 'New', null, null, null],
    ['LN-TATA-801', 'Deepak Malhotra', '9876500666', 'Pitampura, Delhi', 'New Delhi', '110034', 'North Zone', 'Tata Capital', 'Consumer Durable', '61-90', 81, 6200, 18600, 62000, 'New', null, null, null],
  ];

  let added = 0;
  for (const c of demoCases) {
    const exists = await queryGet('SELECT id FROM loan_cases WHERE loan_account_no = ?', [c[0]]);
    if (!exists) {
      await queryRun(
        `INSERT INTO loan_cases (
          loan_account_no, borrower_name, phone, address, city, pincode, area_zone, bank_nbfc,
          product_type, bucket_dpd, dpd_days, emi_amount, overdue_amount, total_outstanding,
          status, assigned_agent_id, ptp_date, ptp_amount, batch_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Demo Batch')`,
        c
      );
      added++;
    }
  }

  res.json({
    message: `Demo data ready (${added} new cases, 3 agents with password Agent@123)`,
    agents_credentials: demoAgents.map((a) => ({ agent_code: a.code, username: a.username, password: 'Agent@123' })),
  });
}));

module.exports = router;
