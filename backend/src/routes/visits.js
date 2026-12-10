const express = require('express');
const multer = require('multer');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate } = require('../db');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { saveVisitPhoto } = require('../utils/storage');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

// POST /api/visits — log field visit with geotagged photo proof & CRM update
router.post('/', authenticate, upload.single('photo'), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const caseId = Number(b.case_id);
  if (!caseId) {
    return res.status(400).json({ error: 'case_id is required' });
  }

  const loanCase = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [caseId]);
  if (!loanCase) {
    return res.status(404).json({ error: 'Loan case not found' });
  }

  if (req.user.role === 'agent' && loanCase.assigned_agent_id !== req.user.id) {
    return res.status(403).json({ error: 'You are not assigned to this case' });
  }

  const visitStatus = String(b.visit_status || 'Visited').trim();
  const lat = b.latitude !== undefined && b.latitude !== '' ? Number(b.latitude) : null;
  const lng = b.longitude !== undefined && b.longitude !== '' ? Number(b.longitude) : null;
  const acc = b.accuracy !== undefined && b.accuracy !== '' ? Number(b.accuracy) : null;
  const collectedAmount = Number(b.collected_amount) || 0;
  const ptpAmount = b.ptp_amount ? Number(b.ptp_amount) : null;
  const ptpDate = b.ptp_date && String(b.ptp_date).trim() ? String(b.ptp_date).trim() : null;
  const nextFollowup = b.next_followup_date && String(b.next_followup_date).trim()
    ? String(b.next_followup_date).trim()
    : (ptpDate || null);

  const photoPath = await saveVisitPhoto(req.file);

  const info = await queryInsert(
    `INSERT INTO visits (
      case_id, agent_id, visit_status, latitude, longitude, accuracy, address_captured,
      photo_path, ptp_date, ptp_amount, collected_amount, payment_mode, remarks, next_followup_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      caseId,
      req.user.id,
      visitStatus,
      Number.isFinite(lat) ? lat : null,
      Number.isFinite(lng) ? lng : null,
      Number.isFinite(acc) ? acc : null,
      String(b.address_captured || '').trim(),
      photoPath,
      ptpDate,
      ptpAmount,
      collectedAmount,
      String(b.payment_mode || '').trim(),
      String(b.remarks || '').trim(),
      nextFollowup,
    ]
  );

  let nextCaseStatus = visitStatus;
  if (collectedAmount > 0 && visitStatus !== 'Collected') {
    nextCaseStatus = 'Collected';
  }
  const newTotalCollected = (Number(loanCase.total_collected) || 0) + collectedAmount;
  const newOverdue = Math.max(0, (Number(loanCase.overdue_amount) || 0) - collectedAmount);

  await queryRun(
    `UPDATE loan_cases SET
      status = ?,
      total_collected = ?,
      overdue_amount = ?,
      last_visit_at = CURRENT_TIMESTAMP,
      next_followup_date = COALESCE(?, next_followup_date),
      ptp_date = COALESCE(?, ptp_date),
      ptp_amount = COALESCE(?, ptp_amount),
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [nextCaseStatus, newTotalCollected, newOverdue, nextFollowup, ptpDate, ptpAmount, caseId]
  );

  const summaryParts = [`Field visit: ${visitStatus}`];
  if (collectedAmount > 0) summaryParts.push(`Collected ₹${collectedAmount}`);
  if (ptpDate) summaryParts.push(`PTP ${ptpDate}${ptpAmount ? ` (₹${ptpAmount})` : ''}`);

  await queryRun(
    `INSERT INTO case_activities (case_id, user_id, activity_type, summary, details)
     VALUES (?, ?, 'visit', ?, ?)`,
    [caseId, req.user.id, summaryParts.join(' · '), String(b.remarks || '').trim()]
  );

  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    await queryRun(
      `INSERT INTO agent_locations (agent_id, latitude, longitude, accuracy, is_on_duty)
       VALUES (?, ?, ?, ?, 1)`,
      [req.user.id, lat, lng, Number.isFinite(acc) ? acc : null]
    );

    await queryRun(
      `INSERT INTO agent_live_status (agent_id, latitude, longitude, accuracy, is_on_duty, last_ping_at)
       VALUES (?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
       ON CONFLICT(agent_id) DO UPDATE SET
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         accuracy = excluded.accuracy,
         is_on_duty = 1,
         last_ping_at = CURRENT_TIMESTAMP`,
      [req.user.id, lat, lng, Number.isFinite(acc) ? acc : null]
    );
  }

  const created = await queryGet(
    `SELECT v.*, lc.loan_account_no, lc.borrower_name, u.agent_code, u.full_name AS agent_name
     FROM visits v
     JOIN loan_cases lc ON lc.id = v.case_id
     JOIN users u ON u.id = v.agent_id
     WHERE v.id = ?`,
    [info.lastInsertRowid]
  );

  res.status(201).json({ visit: created });
}));

// GET /api/visits — list visits (Admin sees all with filters, Agent sees own)
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const clauses = [];
  const params = [];

  if (req.user.role === 'agent') {
    clauses.push('v.agent_id = ?');
    params.push(req.user.id);
  } else if (req.query.agent_id) {
    clauses.push('v.agent_id = ?');
    params.push(Number(req.query.agent_id));
  }

  if (req.query.case_id) {
    clauses.push('v.case_id = ?');
    params.push(Number(req.query.case_id));
  }
  if (req.query.visit_status) {
    clauses.push('v.visit_status = ?');
    params.push(String(req.query.visit_status));
  }
  if (req.query.date_from) {
    clauses.push(`${sqlDate('v.visited_at')} >= ${sqlDate('?')}`);
    params.push(String(req.query.date_from));
  }
  if (req.query.date_to) {
    clauses.push(`${sqlDate('v.visited_at')} <= ${sqlDate('?')}`);
    params.push(String(req.query.date_to));
  }
  if (req.query.has_photo === 'true') {
    clauses.push("v.photo_path != ''");
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

  const visits = await queryAll(
    `SELECT v.*,
            lc.loan_account_no, lc.borrower_name, lc.phone AS borrower_phone, lc.bank_nbfc, lc.area_zone, lc.address AS case_address,
            u.agent_code, u.full_name AS agent_name
     FROM visits v
     JOIN loan_cases lc ON lc.id = v.case_id
     JOIN users u ON u.id = v.agent_id
     ${whereSql}
     ORDER BY v.visited_at DESC, v.id DESC
     LIMIT ?`,
    [...params, limit]
  );

  res.json({ visits });
}));

module.exports = router;
