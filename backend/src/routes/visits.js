const express = require('express');
const multer = require('multer');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate } = require('../db');
const { authenticate, isAgent, isTL } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { saveVisitPhoto } = require('../utils/storage');
const { haversineKm } = require('../utils/geo');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

function generateReceiptNo(caseId) {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `RCP-${datePart}-${caseId}-${rand}`;
}

function formatIstStamp() {
  return new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

// POST /api/visits — log field visit with watermarked photo proof, site verification, auto-receipt & CRM update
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

  if (isAgent(req.user) && loanCase.assigned_agent_id !== req.user.id) {
    return res.status(403).json({ error: 'You are not assigned to this case' });
  }
  if (isTL(req.user)) {
    const teamAgent = loanCase.assigned_agent_id
      ? await queryGet('SELECT tl_id FROM users WHERE id = ?', [loanCase.assigned_agent_id])
      : null;
    if (loanCase.assigned_tl_id !== req.user.id && teamAgent?.tl_id !== req.user.id) {
      return res.status(403).json({ error: 'You do not have access to this team case' });
    }
  }

  const visitStatus = String(b.visit_status || 'Visited').trim();
  const lat = b.latitude !== undefined && b.latitude !== '' ? Number(b.latitude) : null;
  const lng = b.longitude !== undefined && b.longitude !== '' ? Number(b.longitude) : null;
  const acc = b.accuracy !== undefined && b.accuracy !== '' ? Number(b.accuracy) : null;
  const captureSource = String(b.capture_source || 'camera').trim().toLowerCase() === 'gallery' ? 'gallery' : 'camera';
  const collectedAmount = Number(b.collected_amount) || 0;
  const ptpAmount = b.ptp_amount ? Number(b.ptp_amount) : null;
  const ptpDate = b.ptp_date && String(b.ptp_date).trim() ? String(b.ptp_date).trim() : null;
  const nextFollowup = b.next_followup_date && String(b.next_followup_date).trim()
    ? String(b.next_followup_date).trim()
    : (ptpDate || null);

  const receiptNo = collectedAmount > 0
    ? (b.receipt_no && String(b.receipt_no).trim() ? String(b.receipt_no).trim() : generateReceiptNo(caseId))
    : '';

  // Compute site verification distance if case already has pinned coordinates
  let distanceFromCaseM = null;
  if (Number.isFinite(lat) && Number.isFinite(lng) && loanCase.latitude != null && loanCase.longitude != null) {
    distanceFromCaseM = Math.round(haversineKm(lat, lng, Number(loanCase.latitude), Number(loanCase.longitude)) * 1000);
  }

  const gpsText = Number.isFinite(lat) && Number.isFinite(lng)
    ? `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`
    : 'GPS: Unavailable';
  const sourceTag = captureSource === 'camera' ? 'LIVE CAMERA' : 'GALLERY UPLOAD';

  const photoPath = await saveVisitPhoto(req.file, {
    prefix: 'visit',
    watermarkLines: [
      `RecoverTrack | ${req.user.agent_code} | ${loanCase.loan_account_no} | ${visitStatus}`,
      `${formatIstStamp()} IST | ${gpsText} | ${sourceTag}`,
    ],
  });

  const info = await queryInsert(
    `INSERT INTO visits (
      case_id, agent_id, visit_status, latitude, longitude, accuracy, address_captured,
      photo_path, ptp_date, ptp_amount, collected_amount, payment_mode, receipt_no,
      capture_source, distance_from_case_m, remarks, next_followup_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      receiptNo,
      captureSource,
      distanceFromCaseM,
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

  // Pin verified GPS coordinates onto case if not already pinned
  const shouldPinCaseCoords = Number.isFinite(lat) && Number.isFinite(lng) && loanCase.latitude == null && captureSource === 'camera';

  await queryRun(
    `UPDATE loan_cases SET
      status = ?,
      total_collected = ?,
      overdue_amount = ?,
      latitude = COALESCE(latitude, ?),
      longitude = COALESCE(longitude, ?),
      last_visit_at = CURRENT_TIMESTAMP,
      next_followup_date = COALESCE(?, next_followup_date),
      ptp_date = COALESCE(?, ptp_date),
      ptp_amount = COALESCE(?, ptp_amount),
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextCaseStatus,
      newTotalCollected,
      newOverdue,
      shouldPinCaseCoords ? lat : null,
      shouldPinCaseCoords ? lng : null,
      nextFollowup,
      ptpDate,
      ptpAmount,
      caseId,
    ]
  );

  const summaryParts = [`Field visit: ${visitStatus}`];
  if (collectedAmount > 0) summaryParts.push(`Collected ₹${collectedAmount} (${receiptNo})`);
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

// GET /api/visits — Owner sees all; TL sees team visits; Agent sees own visits
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const clauses = [];
  const params = [];

  if (isAgent(req.user)) {
    clauses.push('v.agent_id = ?');
    params.push(req.user.id);
  } else if (isTL(req.user)) {
    clauses.push('(u.tl_id = ? OR lc.assigned_tl_id = ?)');
    params.push(req.user.id, req.user.id);
    if (req.query.agent_id) {
      clauses.push('v.agent_id = ?');
      params.push(Number(req.query.agent_id));
    }
  } else {
    if (req.query.tl_id) {
      clauses.push('(u.tl_id = ? OR lc.assigned_tl_id = ?)');
      params.push(Number(req.query.tl_id), Number(req.query.tl_id));
    }
    if (req.query.agent_id) {
      clauses.push('v.agent_id = ?');
      params.push(Number(req.query.agent_id));
    }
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
            u.agent_code, u.full_name AS agent_name, u.tl_id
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
