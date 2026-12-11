const express = require('express');
const multer = require('multer');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate } = require('../db');
const { authenticate, isAgent, isTL } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { saveVisitPhoto } = require('../utils/storage');
const { calculateTrailKm } = require('../utils/geo');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });

function getIstDateStr() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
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

// GET /api/attendance/today — logged-in agent gets today's punch status
router.get('/today', authenticate, asyncHandler(async (req, res) => {
  const workDate = getIstDateStr();
  const record = await queryGet(
    'SELECT * FROM agent_attendance WHERE agent_id = ? AND work_date = ? ORDER BY id DESC LIMIT 1',
    [req.user.id, workDate]
  );
  res.json({ work_date: workDate, attendance: record || null });
}));

// POST /api/attendance/punch-in — selfie + GPS attendance punch-in
router.post('/punch-in', authenticate, upload.single('photo'), asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Selfie photo is required for Punch-In attendance' });
  }

  const workDate = getIstDateStr();
  const existing = await queryGet(
    'SELECT * FROM agent_attendance WHERE agent_id = ? AND work_date = ? LIMIT 1',
    [req.user.id, workDate]
  );
  if (existing && !existing.punch_out_at) {
    return res.json({ message: 'Already punched in for today', attendance: existing });
  }

  const b = req.body || {};
  const lat = b.latitude !== undefined && b.latitude !== '' ? Number(b.latitude) : null;
  const lng = b.longitude !== undefined && b.longitude !== '' ? Number(b.longitude) : null;

  const gpsText = Number.isFinite(lat) && Number.isFinite(lng)
    ? `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`
    : 'GPS: Pending';

  const photoPath = await saveVisitPhoto(req.file, {
    prefix: 'att-in',
    watermarkLines: [
      `ATTENDANCE PUNCH-IN | ${req.user.agent_code} (${req.user.full_name})`,
      `${formatIstStamp()} IST | ${gpsText}`,
    ],
  });

  const info = await queryInsert(
    `INSERT INTO agent_attendance (agent_id, work_date, punch_in_lat, punch_in_lng, punch_in_photo, status, notes)
     VALUES (?, ?, ?, ?, ?, 'Present', ?)`,
    [req.user.id, workDate, Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null, photoPath, String(b.notes || '').trim()]
  );

  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    await queryRun(
      'INSERT INTO agent_locations (agent_id, latitude, longitude, is_on_duty) VALUES (?, ?, ?, 1)',
      [req.user.id, lat, lng]
    );
    await queryRun(
      `INSERT INTO agent_live_status (agent_id, latitude, longitude, is_on_duty, last_ping_at)
       VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
       ON CONFLICT(agent_id) DO UPDATE SET
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         is_on_duty = 1,
         last_ping_at = CURRENT_TIMESTAMP`,
      [req.user.id, lat, lng]
    );
  }

  const created = await queryGet('SELECT * FROM agent_attendance WHERE id = ?', [info.lastInsertRowid]);
  res.status(201).json({ attendance: created });
}));

// POST /api/attendance/punch-out — end-of-day punch-out with optional selfie + GPS
router.post('/punch-out', authenticate, upload.single('photo'), asyncHandler(async (req, res) => {
  const workDate = getIstDateStr();
  const existing = await queryGet(
    'SELECT * FROM agent_attendance WHERE agent_id = ? AND work_date = ? ORDER BY id DESC LIMIT 1',
    [req.user.id, workDate]
  );
  if (!existing) {
    return res.status(400).json({ error: 'You have not punched in today yet' });
  }

  const b = req.body || {};
  const lat = b.latitude !== undefined && b.latitude !== '' ? Number(b.latitude) : null;
  const lng = b.longitude !== undefined && b.longitude !== '' ? Number(b.longitude) : null;

  let photoPath = existing.punch_out_photo || '';
  if (req.file) {
    const gpsText = Number.isFinite(lat) && Number.isFinite(lng)
      ? `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`
      : 'GPS: Pending';
    photoPath = await saveVisitPhoto(req.file, {
      prefix: 'att-out',
      watermarkLines: [
        `ATTENDANCE PUNCH-OUT | ${req.user.agent_code} (${req.user.full_name})`,
        `${formatIstStamp()} IST | ${gpsText}`,
      ],
    });
  }

  await queryRun(
    `UPDATE agent_attendance
     SET punch_out_at = CURRENT_TIMESTAMP, punch_out_lat = ?, punch_out_lng = ?, punch_out_photo = ?, status = 'Completed', notes = COALESCE(NULLIF(?, ''), notes)
     WHERE id = ?`,
    [Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null, photoPath, String(b.notes || '').trim(), existing.id]
  );

  await queryRun(
    `INSERT INTO agent_live_status (agent_id, is_on_duty, last_ping_at)
     VALUES (?, 0, CURRENT_TIMESTAMP)
     ON CONFLICT(agent_id) DO UPDATE SET is_on_duty = 0, last_ping_at = CURRENT_TIMESTAMP`,
    [req.user.id]
  );

  const updated = await queryGet('SELECT * FROM agent_attendance WHERE id = ?', [existing.id]);
  res.json({ attendance: updated });
}));

// GET /api/attendance — Owner sees all, TL sees team, Agent sees self (+ daily KM traveled!)
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const clauses = [];
  const params = [];

  if (isAgent(req.user)) {
    clauses.push('aa.agent_id = ?');
    params.push(req.user.id);
  } else if (isTL(req.user)) {
    clauses.push('u.tl_id = ?');
    params.push(req.user.id);
    if (req.query.agent_id) {
      clauses.push('aa.agent_id = ?');
      params.push(Number(req.query.agent_id));
    }
  } else {
    if (req.query.tl_id) {
      clauses.push('u.tl_id = ?');
      params.push(Number(req.query.tl_id));
    }
    if (req.query.agent_id) {
      clauses.push('aa.agent_id = ?');
      params.push(Number(req.query.agent_id));
    }
  }

  if (req.query.date) {
    clauses.push('aa.work_date = ?');
    params.push(String(req.query.date));
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(150, Math.max(1, Number(req.query.limit) || 60));

  const records = await queryAll(`
    SELECT aa.*, u.agent_code, u.full_name AS agent_name, u.phone,
           tl.agent_code AS tl_code, tl.full_name AS tl_name,
           (SELECT COUNT(*) FROM visits v WHERE v.agent_id = aa.agent_id AND ${sqlDate('v.visited_at')} = ${sqlDate('aa.work_date')}) AS visits_count
    FROM agent_attendance aa
    JOIN users u ON u.id = aa.agent_id
    LEFT JOIN users tl ON tl.id = u.tl_id
    ${whereSql}
    ORDER BY aa.work_date DESC, aa.punch_in_at DESC
    LIMIT ?
  `, [...params, limit]);

  // Compute daily KM traveled from agent_locations breadcrumbs
  const enriched = await Promise.all(
    records.map(async (r) => {
      const trail = await queryAll(
        `SELECT latitude, longitude FROM agent_locations WHERE agent_id = ? AND ${sqlDate('recorded_at')} = ${sqlDate('?')} ORDER BY recorded_at ASC`,
        [r.agent_id, r.work_date]
      );
      return {
        ...r,
        distance_km: calculateTrailKm(trail),
        gps_pings_count: trail.length,
      };
    })
  );

  res.json({ attendance: enriched });
}));

module.exports = router;
