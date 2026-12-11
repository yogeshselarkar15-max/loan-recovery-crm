const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { authenticate, requireAdmin, requireOwnerOrTL, isOwner, isTL, isAgent } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const { haversineKm, geocodeAreaCached } = require('../utils/geo');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function computeBucket(dpdDays, rawBucket) {
  if (rawBucket && String(rawBucket).trim()) return String(rawBucket).trim();
  const dpd = Number(dpdDays) || 0;
  if (dpd <= 0) return 'Current';
  if (dpd <= 30) return '1-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= 90) return '61-90';
  return '90+';
}

function enrichCaseAlerts(c) {
  let brokenPtpDays = 0;
  let escalationLevel = '';
  if (c.ptp_date && !['Collected', 'Closed'].includes(c.status)) {
    const todayStr = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const ptp = String(c.ptp_date).slice(0, 10);
    if (ptp && ptp < todayStr) {
      const diffMs = new Date(`${todayStr}T00:00:00Z`).getTime() - new Date(`${ptp}T00:00:00Z`).getTime();
      brokenPtpDays = Math.max(1, Math.round(diffMs / 86400000));
      if (brokenPtpDays >= 7) escalationLevel = 'Critical (Owner)';
      else if (brokenPtpDays >= 3) escalationLevel = 'High (TL)';
      else escalationLevel = 'Warning';
    }
  }
  return { ...c, broken_ptp_days: brokenPtpDays, escalation_level: escalationLevel };
}

function buildTeamScopeClause(user) {
  if (isAgent(user)) {
    return { clause: 'lc.assigned_agent_id = ?', params: [user.id] };
  }
  if (isTL(user)) {
    return {
      clause: '(lc.assigned_tl_id = ? OR lc.assigned_agent_id IN (SELECT id FROM users WHERE tl_id = ?))',
      params: [user.id, user.id],
    };
  }
  return { clause: '', params: [] };
}

async function canAccessCase(user, loanCase) {
  if (isOwner(user)) return true;
  if (isAgent(user)) return loanCase.assigned_agent_id === user.id;
  if (isTL(user)) {
    if (loanCase.assigned_tl_id === user.id) return true;
    if (loanCase.assigned_agent_id) {
      const ag = await queryGet('SELECT tl_id FROM users WHERE id = ?', [loanCase.assigned_agent_id]);
      return Boolean(ag && ag.tl_id === user.id);
    }
  }
  return false;
}

function buildCaseFilterWhere(query, user) {
  const clauses = [];
  const params = [];

  const scope = buildTeamScopeClause(user);
  if (scope.clause) {
    clauses.push(scope.clause);
    params.push(...scope.params);
  }

  if (isOwner(user) && query.assigned_tl_id) {
    if (query.assigned_tl_id === 'unassigned') {
      clauses.push('lc.assigned_tl_id IS NULL');
    } else {
      const tlId = Number(query.assigned_tl_id);
      clauses.push('(lc.assigned_tl_id = ? OR lc.assigned_agent_id IN (SELECT id FROM users WHERE tl_id = ?))');
      params.push(tlId, tlId);
    }
  }

  if (!isAgent(user) && query.assigned_agent_id) {
    if (query.assigned_agent_id === 'unassigned') {
      clauses.push('lc.assigned_agent_id IS NULL');
    } else {
      clauses.push('lc.assigned_agent_id = ?');
      params.push(Number(query.assigned_agent_id));
    }
  }

  if (query.bank_nbfc) {
    clauses.push('lc.bank_nbfc = ?');
    params.push(String(query.bank_nbfc));
  }
  if (query.bucket_dpd) {
    clauses.push('lc.bucket_dpd = ?');
    params.push(String(query.bucket_dpd));
  }
  if (query.area_zone) {
    clauses.push('lc.area_zone = ?');
    params.push(String(query.area_zone));
  }
  if (query.status) {
    clauses.push('lc.status = ?');
    params.push(String(query.status));
  }
  if (query.settlement_status) {
    clauses.push('lc.settlement_status = ?');
    params.push(String(query.settlement_status));
  }
  if (query.batch_name) {
    clauses.push('lc.batch_name = ?');
    params.push(String(query.batch_name));
  }

  const ptpDateSql = sqlDate("NULLIF(lc.ptp_date, '')");
  if (query.ptp_filter === 'today') {
    clauses.push(`${ptpDateSql} = ${sqlToday()}`);
  } else if (query.ptp_filter === 'overdue') {
    clauses.push(`NULLIF(lc.ptp_date, '') IS NOT NULL AND ${ptpDateSql} < ${sqlToday()} AND lc.status NOT IN ('Collected', 'Closed')`);
  } else if (query.ptp_filter === 'upcoming') {
    clauses.push(`NULLIF(lc.ptp_date, '') IS NOT NULL AND ${ptpDateSql} >= ${sqlToday()}`);
  }

  if (query.search && String(query.search).trim()) {
    const q = `%${String(query.search).trim()}%`;
    clauses.push('(LOWER(lc.loan_account_no) LIKE LOWER(?) OR LOWER(lc.borrower_name) LIKE LOWER(?) OR LOWER(lc.phone) LIKE LOWER(?) OR LOWER(lc.area_zone) LIKE LOWER(?) OR LOWER(lc.pincode) LIKE LOWER(?))');
    params.push(q, q, q, q, q);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return { whereSql, params };
}

// GET /api/cases/filters — distinct values scoped to Owner / TL / Agent
router.get('/filters', authenticate, asyncHandler(async (req, res) => {
  const scope = buildTeamScopeClause(req.user);

  const distinctCol = async (col) => {
    const baseWhere = scope.clause
      ? `WHERE ${scope.clause} AND lc.${col} IS NOT NULL AND lc.${col} != ''`
      : `WHERE lc.${col} IS NOT NULL AND lc.${col} != ''`;
    const rows = await queryAll(
      `SELECT DISTINCT lc.${col} AS val FROM loan_cases lc ${baseWhere} ORDER BY lc.${col} ASC`,
      scope.params
    );
    return rows.map((r) => r.val);
  };

  const [banks, buckets, zones, statuses, batches] = await Promise.all([
    distinctCol('bank_nbfc'),
    distinctCol('bucket_dpd'),
    distinctCol('area_zone'),
    distinctCol('status'),
    distinctCol('batch_name'),
  ]);

  res.json({ banks, buckets, zones, statuses, batches });
}));

// GET /api/cases/template — download sample Excel template
router.get('/template', authenticate, requireOwnerOrTL, (req, res) => {
  const sampleRows = [
    {
      loan_account_no: 'LN-HDFC-1001',
      borrower_name: 'Ramesh Kumar Sharma',
      phone: '9876543210',
      alt_phone: '9811223344',
      address: 'House 42, Sector 14, Near Metro Station',
      city: 'Gurugram',
      pincode: '122001',
      area_zone: 'South Zone',
      bank_nbfc: 'HDFC Bank',
      product_type: 'Personal Loan',
      dpd_days: 45,
      bucket_dpd: '31-60',
      emi_amount: 12500,
      overdue_amount: 25000,
      total_outstanding: 185000,
      assigned_agent_code: '',
    },
    {
      loan_account_no: 'LN-BAJAJ-2002',
      borrower_name: 'Sunita Verma',
      phone: '9988776655',
      alt_phone: '',
      address: 'Plot 19, Shastri Nagar',
      city: 'Jaipur',
      pincode: '302016',
      area_zone: 'North Zone',
      bank_nbfc: 'Bajaj Finance',
      product_type: 'Two Wheeler Loan',
      dpd_days: 78,
      bucket_dpd: '61-90',
      emi_amount: 4200,
      overdue_amount: 12600,
      total_outstanding: 54000,
      assigned_agent_code: '',
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'LoanCases');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="loan_recovery_template.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// GET /api/cases/export — export segregated/filtered cases to Excel
router.get('/export', authenticate, asyncHandler(async (req, res) => {
  const { whereSql, params } = buildCaseFilterWhere(req.query, req.user);
  const rows = await queryAll(
    `SELECT lc.loan_account_no, lc.borrower_name, lc.phone, lc.alt_phone, lc.address, lc.city, lc.pincode,
            lc.area_zone, lc.bank_nbfc, lc.product_type, lc.bucket_dpd, lc.dpd_days, lc.emi_amount,
            lc.overdue_amount, lc.total_outstanding, lc.total_collected, lc.status,
            lc.settlement_status, lc.settlement_amount,
            lc.ptp_date, lc.ptp_amount, lc.next_followup_date, lc.last_visit_at,
            tl.agent_code AS assigned_tl_code, tl.full_name AS assigned_tl_name,
            u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name
     FROM loan_cases lc
     LEFT JOIN users tl ON tl.id = lc.assigned_tl_id
     LEFT JOIN users u ON u.id = lc.assigned_agent_id
     ${whereSql}
     ORDER BY lc.updated_at DESC`,
    params
  );

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'SegregatedCases');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="loan_cases_export.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
}));

// GET /api/cases — paginated & segregated cases list
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const offset = (page - 1) * limit;

  const { whereSql, params } = buildCaseFilterWhere(req.query, req.user);

  const totalRow = await queryGet(
    `SELECT COUNT(*) AS total, COALESCE(SUM(lc.overdue_amount), 0) AS total_overdue, COALESCE(SUM(lc.total_collected), 0) AS total_collected FROM loan_cases lc ${whereSql}`,
    params
  );

  const ptpDateSql = sqlDate("NULLIF(lc.ptp_date, '')");
  const cases = await queryAll(
    `SELECT lc.*,
            tl.agent_code AS assigned_tl_code, tl.full_name AS assigned_tl_name,
            u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name, u.phone AS assigned_agent_phone,
            (SELECT COUNT(*) FROM visits v WHERE v.case_id = lc.id) AS visit_count
     FROM loan_cases lc
     LEFT JOIN users tl ON tl.id = lc.assigned_tl_id
     LEFT JOIN users u ON u.id = lc.assigned_agent_id
     ${whereSql}
     ORDER BY
       CASE WHEN NULLIF(lc.ptp_date, '') IS NOT NULL AND ${ptpDateSql} < ${sqlToday()} AND lc.status NOT IN ('Collected', 'Closed') THEN 0
            WHEN ${ptpDateSql} = ${sqlToday()} THEN 1 ELSE 2 END,
       lc.overdue_amount DESC,
       lc.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const enrichedCases = cases.map(enrichCaseAlerts);
  const brokenPtpCount = enrichedCases.filter((c) => c.broken_ptp_days > 0).length;

  res.json({
    cases: enrichedCases,
    pagination: {
      page,
      limit,
      total: totalRow.total,
      totalPages: Math.ceil(totalRow.total / limit) || 1,
    },
    summary: {
      total_cases: totalRow.total,
      total_overdue: totalRow.total_overdue,
      total_collected: totalRow.total_collected,
      broken_ptp_count: brokenPtpCount,
    },
  });
}));

// GET /api/cases/nearby — nearest borrowers sorted by distance + Google Maps multi-stop route URL
router.get('/nearby', authenticate, asyncHandler(async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Current GPS lat and lng are required' });
  }

  const radiusKm = req.query.radius_km === 'all' ? null : (Number(req.query.radius_km) || 10);
  const scope = buildTeamScopeClause(req.user);
  const whereClause = scope.clause
    ? `WHERE ${scope.clause} AND lc.status NOT IN ('Collected', 'Closed')`
    : `WHERE lc.status NOT IN ('Collected', 'Closed')`;

  const rows = await queryAll(
    `SELECT lc.*,
            (SELECT COUNT(*) FROM visits v WHERE v.case_id = lc.id) AS visit_count
     FROM loan_cases lc
     ${whereClause}
     ORDER BY lc.overdue_amount DESC
     LIMIT 120`,
    scope.params
  );

  // Opportunistically geocode up to 6 distinct missing pincode/city groups per request
  const seenKeys = new Set();
  for (const c of rows) {
    if (c.latitude != null && c.longitude != null) continue;
    const key = `${c.pincode || ''}|${c.city || ''}|${c.area_zone || ''}`.toLowerCase();
    if (seenKeys.has(key) || seenKeys.size >= 6) continue;
    seenKeys.add(key);
    const coords = await geocodeAreaCached({ pincode: c.pincode, city: c.city, area_zone: c.area_zone });
    if (coords) {
      c.latitude = coords.latitude;
      c.longitude = coords.longitude;
      c.geo_approx = true;
      await queryRun(
        'UPDATE loan_cases SET latitude = COALESCE(latitude, ?), longitude = COALESCE(longitude, ?) WHERE id = ?',
        [coords.latitude, coords.longitude, c.id]
      );
    }
  }

  const withDistance = [];
  const unlocated = [];

  for (const raw of rows) {
    const c = enrichCaseAlerts(raw);
    if (c.latitude != null && c.longitude != null) {
      const dist = Math.round(haversineKm(lat, lng, Number(c.latitude), Number(c.longitude)) * 100) / 100;
      if (radiusKm === null || dist <= radiusKm) {
        withDistance.push({ ...c, distance_km: dist });
      }
    } else {
      unlocated.push({ ...c, distance_km: null });
    }
  }

  withDistance.sort((a, b) => a.distance_km - b.distance_km);

  // Build Google Maps multi-stop route URL for up to 8 nearest stops
  let routeUrl = null;
  const stops = withDistance.slice(0, 8);
  if (stops.length > 0) {
    const dest = `${stops[stops.length - 1].latitude},${stops[stops.length - 1].longitude}`;
    const waypoints = stops.slice(0, -1).map((s) => `${s.latitude},${s.longitude}`).join('|');
    routeUrl = `https://www.google.com/maps/dir/?api=1&origin=${lat},${lng}&destination=${dest}${waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : ''}&travelmode=driving`;
  }

  res.json({
    cases: radiusKm === null ? [...withDistance, ...unlocated] : withDistance,
    located_count: withDistance.length,
    unlocated_count: unlocated.length,
    route_url: routeUrl,
  });
}));

// POST /api/cases — manual single case creation (Owner or TL for their team)
router.post('/', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const b = req.body || {};
  if (!b.loan_account_no || !b.borrower_name) {
    return res.status(400).json({ error: 'Loan account number and borrower name are required' });
  }

  const loanNo = String(b.loan_account_no).trim();
  const existing = await queryGet('SELECT id FROM loan_cases WHERE loan_account_no = ?', [loanNo]);
  if (existing) {
    return res.status(409).json({ error: `Case with Loan Account No "${loanNo}" already exists` });
  }

  let agentId = b.assigned_agent_id ? Number(b.assigned_agent_id) : null;
  let tlId = isTL(req.user) ? req.user.id : (b.assigned_tl_id ? Number(b.assigned_tl_id) : null);

  if (agentId) {
    const ag = await queryGet("SELECT id, tl_id FROM users WHERE id = ? AND role = 'agent'", [agentId]);
    if (!ag) return res.status(400).json({ error: 'Assigned agent not found' });
    if (isTL(req.user) && ag.tl_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only assign cases to agents in your own team' });
    }
    if (!tlId && ag.tl_id) tlId = ag.tl_id;
  }

  const status = b.status || (agentId || tlId ? 'Assigned' : 'New');
  const dpd = Number(b.dpd_days) || 0;
  const bucket = computeBucket(dpd, b.bucket_dpd);

  const info = await queryInsert(
    `INSERT INTO loan_cases (
      loan_account_no, borrower_name, phone, alt_phone, address, city, pincode, area_zone,
      bank_nbfc, product_type, bucket_dpd, dpd_days, emi_amount, overdue_amount,
      total_outstanding, status, assigned_tl_id, assigned_agent_id, next_followup_date, batch_name, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      loanNo,
      String(b.borrower_name).trim(),
      String(b.phone || '').trim(),
      String(b.alt_phone || '').trim(),
      String(b.address || '').trim(),
      String(b.city || '').trim(),
      String(b.pincode || '').trim(),
      String(b.area_zone || '').trim(),
      String(b.bank_nbfc || '').trim(),
      String(b.product_type || 'Personal Loan').trim(),
      bucket,
      dpd,
      Number(b.emi_amount) || 0,
      Number(b.overdue_amount) || 0,
      Number(b.total_outstanding) || 0,
      status,
      tlId,
      agentId,
      b.next_followup_date || null,
      String(b.batch_name || 'Manual Entry').trim(),
      String(b.notes || '').trim(),
    ]
  );

  const caseId = info.lastInsertRowid;
  await queryRun(
    `INSERT INTO case_activities (case_id, user_id, activity_type, summary, details)
     VALUES (?, ?, 'import', 'Case created manually', ?)`,
    [caseId, req.user.id, agentId ? `Assigned to agent #${agentId}` : (tlId ? `Assigned to TL #${tlId}` : 'Unassigned')]
  );

  const created = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [caseId]);
  res.status(201).json({ case: created });
}));

function pickField(normRow, aliases) {
  for (const key of aliases) {
    if (normRow[key] !== undefined && normRow[key] !== null && String(normRow[key]).trim() !== '') {
      return String(normRow[key]).trim();
    }
  }
  return '';
}

function parseMoney(rawVal) {
  if (rawVal === undefined || rawVal === null || rawVal === '') return 0;
  if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : 0;
  const cleaned = String(rawVal).replace(/[^0-9.-]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

// POST /api/cases/import — bulk Excel/CSV import (Owner or TL scoped to their team)
router.post('/import', authenticate, requireOwnerOrTL, upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload an Excel (.xlsx/.xls) or CSV file' });
  }

  const batchName = String(req.body.batch_name || req.file.originalname || `Batch-${new Date().toISOString().slice(0, 10)}`).trim();
  const autoAssignByZone = req.body.auto_assign_by_zone === 'true' || req.body.auto_assign_by_zone === true;
  const defaultTlId = isTL(req.user) ? req.user.id : (req.body.assigned_tl_id ? Number(req.body.assigned_tl_id) : null);

  let rows = [];
  try {
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheet = workbook.SheetNames[0];
    rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { defval: '' });
  } catch (err) {
    return res.status(400).json({ error: 'Unable to parse spreadsheet file. Please use valid .xlsx or .csv format.' });
  }

  if (!rows.length) {
    return res.status(400).json({ error: 'Spreadsheet is empty' });
  }

  const agents = isTL(req.user)
    ? await queryAll("SELECT id, agent_code, username, assigned_zone, tl_id FROM users WHERE role = 'agent' AND is_active = 1 AND tl_id = ?", [req.user.id])
    : await queryAll("SELECT id, agent_code, username, assigned_zone, tl_id FROM users WHERE role = 'agent' AND is_active = 1");

  const agentByCode = new Map();
  for (const a of agents) {
    agentByCode.set(a.agent_code.toLowerCase(), a);
    agentByCode.set(a.username.toLowerCase(), a);
  }

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const raw = rows[idx];
    const norm = {};
    for (const [k, v] of Object.entries(raw)) {
      norm[String(k).toLowerCase().replace(/[^a-z0-9]/g, '')] = v;
    }

    const loanNo = pickField(norm, ['loanaccountno', 'loanaccountnumber', 'loanno', 'loannumber', 'lan', 'accountno', 'accountnumber', 'loanid', 'caseid', 'agreementno', 'applno']);
    const borrowerName = pickField(norm, ['borrowername', 'customername', 'name', 'clientname', 'applicantname', 'partyname']);

    if (!loanNo || !borrowerName) {
      skipped++;
      if (errors.length < 10) {
        errors.push(`Row ${idx + 2}: Missing loan_account_no or borrower_name`);
      }
      continue;
    }

    const phone = pickField(norm, ['phone', 'mobile', 'mobileno', 'mobilenumber', 'phonenumber', 'contact', 'contactno']);
    const altPhone = pickField(norm, ['altphone', 'alternateno', 'altmobile', 'secondaryphone']);
    const address = pickField(norm, ['address', 'fulladdress', 'residenceaddress', 'location', 'customeraddress']);
    const city = pickField(norm, ['city', 'town', 'district']);
    const pincode = pickField(norm, ['pincode', 'pin', 'zipcode', 'postalcode']);
    const areaZone = pickField(norm, ['areazone', 'zone', 'area', 'locality', 'branch', 'territory']) || city;
    const bankNbfc = pickField(norm, ['banknbfc', 'bank', 'nbfc', 'portfolio', 'lender', 'client', 'financier', 'company']);
    const productType = pickField(norm, ['producttype', 'product', 'loantype', 'scheme']) || 'Personal Loan';
    const dpdDays = Math.round(parseMoney(pickField(norm, ['dpddays', 'dpd', 'overduedays', 'bucketdays'])));
    const bucketDpd = computeBucket(dpdDays, pickField(norm, ['bucketdpd', 'bucket', 'dpdbucket']));
    const emiAmount = parseMoney(pickField(norm, ['emiamount', 'emi', 'installment', 'emiamt']));
    const overdueAmount = parseMoney(pickField(norm, ['overdueamount', 'overdueamt', 'overdue', 'totaloverdue', 'dueamount', 'dueamt', 'totaldue', 'emidue', 'pendingamount', 'pending', 'due', 'amount']));
    const totalOutstanding = parseMoney(pickField(norm, ['totaloutstanding', 'outstanding', 'outstandingamt', 'pos', 'posamt', 'tos', 'principaloutstanding', 'loanamount', 'principal'])) || overdueAmount;
    const agentCodeRaw = pickField(norm, ['assignedagentcode', 'agentcode', 'agentid', 'agent', 'agentname']);

    let assignedAgentId = null;
    let assignedTlId = defaultTlId;
    if (agentCodeRaw && agentByCode.has(agentCodeRaw.toLowerCase())) {
      const ag = agentByCode.get(agentCodeRaw.toLowerCase());
      assignedAgentId = ag.id;
      if (ag.tl_id) assignedTlId = ag.tl_id;
    } else if (autoAssignByZone && areaZone) {
      const matched = agents.find(
        (a) => a.assigned_zone && (areaZone.toLowerCase().includes(a.assigned_zone.toLowerCase()) || a.assigned_zone.toLowerCase().includes(areaZone.toLowerCase()))
      );
      if (matched) {
        assignedAgentId = matched.id;
        if (matched.tl_id) assignedTlId = matched.tl_id;
      }
    }

    const existing = await queryGet('SELECT id, assigned_tl_id FROM loan_cases WHERE loan_account_no = ?', [loanNo]);
    if (existing) {
      if (isTL(req.user) && existing.assigned_tl_id && existing.assigned_tl_id !== req.user.id) {
        skipped++;
        continue;
      }
      await queryRun(
        `UPDATE loan_cases SET
          borrower_name = ?, phone = ?, alt_phone = ?, address = ?, city = ?, pincode = ?, area_zone = ?,
          bank_nbfc = ?, product_type = ?, bucket_dpd = ?, dpd_days = ?, emi_amount = ?, overdue_amount = ?,
          total_outstanding = ?, assigned_tl_id = COALESCE(?, assigned_tl_id), assigned_agent_id = COALESCE(?, assigned_agent_id),
          batch_name = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          borrowerName, phone, altPhone, address, city, pincode, areaZone,
          bankNbfc, productType, bucketDpd, dpdDays, emiAmount, overdueAmount,
          totalOutstanding, assignedTlId, assignedAgentId, batchName, existing.id,
        ]
      );
      updated++;
    } else {
      const status = assignedAgentId || assignedTlId ? 'Assigned' : 'New';
      await queryRun(
        `INSERT INTO loan_cases (
          loan_account_no, borrower_name, phone, alt_phone, address, city, pincode, area_zone,
          bank_nbfc, product_type, bucket_dpd, dpd_days, emi_amount, overdue_amount,
          total_outstanding, status, assigned_tl_id, assigned_agent_id, batch_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loanNo, borrowerName, phone, altPhone, address, city, pincode, areaZone,
          bankNbfc, productType, bucketDpd, dpdDays, emiAmount, overdueAmount,
          totalOutstanding, status, assignedTlId, assignedAgentId, batchName,
        ]
      );
      inserted++;
    }
  }

  res.json({
    message: 'Import completed',
    batch_name: batchName,
    total_rows: rows.length,
    inserted,
    updated,
    skipped,
    errors,
  });
}));

// POST /api/cases/bulk-assign — Owner assigns to TL or Agent; TL assigns team cases to own Agents
router.post('/bulk-assign', authenticate, requireOwnerOrTL, asyncHandler(async (req, res) => {
  const { case_ids, agent_id, tl_id, auto_assign_by_zone } = req.body || {};

  if (auto_assign_by_zone) {
    const agents = isTL(req.user)
      ? await queryAll("SELECT id, agent_code, full_name, assigned_zone, tl_id FROM users WHERE role = 'agent' AND is_active = 1 AND tl_id = ? AND assigned_zone != ''", [req.user.id])
      : await queryAll("SELECT id, agent_code, full_name, assigned_zone, tl_id FROM users WHERE role = 'agent' AND is_active = 1 AND assigned_zone != ''");

    let targetCases = [];
    if (Array.isArray(case_ids) && case_ids.length) {
      targetCases = await queryAll(
        `SELECT id, area_zone, city, pincode, assigned_tl_id, assigned_agent_id FROM loan_cases WHERE id IN (${case_ids.map(() => '?').join(',')})`,
        case_ids.map(Number)
      );
    } else if (isTL(req.user)) {
      targetCases = await queryAll('SELECT id, area_zone, city, pincode, assigned_tl_id, assigned_agent_id FROM loan_cases WHERE assigned_tl_id = ? AND assigned_agent_id IS NULL', [req.user.id]);
    } else {
      targetCases = await queryAll('SELECT id, area_zone, city, pincode, assigned_tl_id, assigned_agent_id FROM loan_cases WHERE assigned_agent_id IS NULL');
    }

    let assignedCount = 0;
    for (const c of targetCases) {
      if (!(await canAccessCase(req.user, c))) continue;
      const haystack = `${c.area_zone} ${c.city} ${c.pincode}`.toLowerCase();
      const matched = agents.find((a) => {
        const zones = a.assigned_zone.split(',').map((z) => z.trim().toLowerCase()).filter(Boolean);
        return zones.some((z) => haystack.includes(z));
      });
      if (matched) {
        await queryRun(
          "UPDATE loan_cases SET assigned_agent_id = ?, assigned_tl_id = COALESCE(?, assigned_tl_id), status = CASE WHEN status = 'New' THEN 'Assigned' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [matched.id, matched.tl_id, c.id]
        );
        await queryRun(
          "INSERT INTO case_activities (case_id, user_id, activity_type, summary) VALUES (?, ?, 'assignment', ?)",
          [c.id, req.user.id, `Auto-assigned to ${matched.full_name} (${matched.agent_code}) by zone`]
        );
        assignedCount++;
      }
    }

    return res.json({ message: `Auto-assigned ${assignedCount} cases by zone`, assignedCount });
  }

  if (!Array.isArray(case_ids) || !case_ids.length) {
    return res.status(400).json({ error: 'Select at least one case' });
  }

  const cleanIds = case_ids.map(Number).filter(Number.isFinite);

  // Verify TL only touches their own team's cases
  if (isTL(req.user)) {
    const selectedRows = await queryAll(
      `SELECT id, assigned_tl_id, assigned_agent_id FROM loan_cases WHERE id IN (${cleanIds.map(() => '?').join(',')})`,
      cleanIds
    );
    for (const row of selectedRows) {
      if (!(await canAccessCase(req.user, row))) {
        return res.status(403).json({ error: 'You cannot reassign cases outside your team' });
      }
    }
  }

  // Assigning to a TL team (Owner only)
  if (tl_id !== undefined && !agent_id) {
    if (!isOwner(req.user)) {
      return res.status(403).json({ error: 'Only Owner can transfer cases between Team Leaders' });
    }
    const targetTlId = tl_id ? Number(tl_id) : null;
    let tlLabel = 'Unassigned TL';
    if (targetTlId) {
      const tl = await queryGet("SELECT id, full_name, agent_code FROM users WHERE id = ? AND role = 'tl'", [targetTlId]);
      if (!tl) return res.status(404).json({ error: 'Target Team Leader not found' });
      tlLabel = `${tl.full_name} (${tl.agent_code})`;
    }
    const placeholders = cleanIds.map(() => '?').join(',');
    await queryRun(
      `UPDATE loan_cases SET assigned_tl_id = ?, assigned_agent_id = NULL, status = CASE WHEN status = 'New' AND ? IS NOT NULL THEN 'Assigned' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [targetTlId, targetTlId, ...cleanIds]
    );
    for (const cid of cleanIds) {
      await queryRun(
        "INSERT INTO case_activities (case_id, user_id, activity_type, summary) VALUES (?, ?, 'assignment', ?)",
        [cid, req.user.id, targetTlId ? `Assigned to Team Leader ${tlLabel}` : 'Unassigned from TL']
      );
    }
    return res.json({ message: `Updated ${cleanIds.length} cases for ${tlLabel}`, count: cleanIds.length });
  }

  const targetAgentId = agent_id ? Number(agent_id) : null;
  let targetAgentTlId = null;
  let agentLabel = 'Unassigned';
  if (targetAgentId) {
    const agent = await queryGet("SELECT id, full_name, agent_code, tl_id FROM users WHERE id = ? AND role = 'agent'", [targetAgentId]);
    if (!agent) return res.status(404).json({ error: 'Target agent not found' });
    if (isTL(req.user) && agent.tl_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only assign cases to agents in your own team' });
    }
    agentLabel = `${agent.full_name} (${agent.agent_code})`;
    targetAgentTlId = agent.tl_id || null;
  }

  const placeholders = cleanIds.map(() => '?').join(',');
  if (targetAgentId) {
    await queryRun(
      `UPDATE loan_cases SET assigned_agent_id = ?, assigned_tl_id = COALESCE(?, assigned_tl_id), status = CASE WHEN status = 'New' THEN 'Assigned' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [targetAgentId, targetAgentTlId, ...cleanIds]
    );
  } else {
    await queryRun(
      `UPDATE loan_cases SET assigned_agent_id = NULL, status = CASE WHEN status = 'Assigned' AND assigned_tl_id IS NULL THEN 'New' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      cleanIds
    );
  }

  for (const cid of cleanIds) {
    await queryRun(
      "INSERT INTO case_activities (case_id, user_id, activity_type, summary) VALUES (?, ?, 'assignment', ?)",
      [cid, req.user.id, targetAgentId ? `Assigned to ${agentLabel}` : 'Unassigned from agent']
    );
  }

  res.json({ message: `Updated ${cleanIds.length} cases`, count: cleanIds.length });
}));

// POST /api/cases/bulk-delete — Owner permanently deletes selected loan cases
router.post('/bulk-delete', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { case_ids } = req.body || {};
  if (!Array.isArray(case_ids) || !case_ids.length) {
    return res.status(400).json({ error: 'Select at least one loan case to delete' });
  }
  const cleanIds = case_ids.map(Number).filter(Number.isFinite);
  if (!cleanIds.length) {
    return res.status(400).json({ error: 'Invalid case IDs' });
  }
  const placeholders = cleanIds.map(() => '?').join(',');
  const result = await queryRun(`DELETE FROM loan_cases WHERE id IN (${placeholders})`, cleanIds);
  res.json({ message: `Deleted ${result.changes} loan case(s) permanently`, deletedCount: result.changes });
}));

// GET /api/cases/:id — single case detail with visits & CRM activity timeline
router.get('/:id', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const loanCase = await queryGet(
    `SELECT lc.*,
            tl.agent_code AS assigned_tl_code, tl.full_name AS assigned_tl_name,
            u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name, u.phone AS assigned_agent_phone
     FROM loan_cases lc
     LEFT JOIN users tl ON tl.id = lc.assigned_tl_id
     LEFT JOIN users u ON u.id = lc.assigned_agent_id
     WHERE lc.id = ?`,
    [id]
  );

  if (!loanCase) {
    return res.status(404).json({ error: 'Case not found' });
  }
  if (!(await canAccessCase(req.user, loanCase))) {
    return res.status(403).json({ error: 'You do not have access to this case' });
  }

  const [visits, activities] = await Promise.all([
    queryAll(
      `SELECT v.*, u.agent_code, u.full_name AS agent_name
       FROM visits v
       JOIN users u ON u.id = v.agent_id
       WHERE v.case_id = ?
       ORDER BY v.visited_at DESC`,
      [id]
    ),
    queryAll(
      `SELECT ca.*, u.full_name AS user_name, u.agent_code, u.role
       FROM case_activities ca
       LEFT JOIN users u ON u.id = ca.user_id
       WHERE ca.case_id = ?
       ORDER BY ca.created_at DESC, ca.id DESC`,
      [id]
    ),
  ]);

  res.json({ case: loanCase, visits, activities });
}));

// PATCH /api/cases/:id — update case status, assignment, settlement, or notes
router.patch('/:id', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Case not found' });

  if (!(await canAccessCase(req.user, existing))) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const b = req.body || {};

  let nextAgentId = existing.assigned_agent_id;
  let nextTlId = existing.assigned_tl_id;

  if (b.assigned_tl_id !== undefined && isOwner(req.user)) {
    nextTlId = b.assigned_tl_id ? Number(b.assigned_tl_id) : null;
  }

  if (b.assigned_agent_id !== undefined && !isAgent(req.user)) {
    if (b.assigned_agent_id) {
      const ag = await queryGet("SELECT id, tl_id FROM users WHERE id = ? AND role = 'agent'", [Number(b.assigned_agent_id)]);
      if (!ag) return res.status(400).json({ error: 'Agent not found' });
      if (isTL(req.user) && ag.tl_id !== req.user.id) {
        return res.status(403).json({ error: 'You can only assign to your own team agents' });
      }
      nextAgentId = ag.id;
      if (ag.tl_id) nextTlId = ag.tl_id;
    } else {
      nextAgentId = null;
    }
  }

  let nextSettlementStatus = existing.settlement_status || '';
  if (b.settlement_status !== undefined) {
    const reqSet = String(b.settlement_status);
    if (['Approved', 'Settled'].includes(reqSet) && !isOwner(req.user)) {
      return res.status(403).json({ error: 'Only Company Owner can approve or finalize settlements' });
    }
    nextSettlementStatus = reqSet;
  }

  const nextStatus = b.status !== undefined ? String(b.status) : existing.status;

  await queryRun(
    `UPDATE loan_cases SET
      status = ?,
      assigned_tl_id = ?,
      assigned_agent_id = ?,
      next_followup_date = ?,
      ptp_date = ?,
      ptp_amount = ?,
      settlement_amount = ?,
      settlement_status = ?,
      notes = ?,
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextStatus,
      nextTlId,
      nextAgentId,
      b.next_followup_date !== undefined ? (b.next_followup_date || null) : existing.next_followup_date,
      b.ptp_date !== undefined ? (b.ptp_date || null) : existing.ptp_date,
      b.ptp_amount !== undefined ? (b.ptp_amount ? Number(b.ptp_amount) : null) : existing.ptp_amount,
      b.settlement_amount !== undefined ? (b.settlement_amount ? Number(b.settlement_amount) : null) : existing.settlement_amount,
      nextSettlementStatus,
      b.notes !== undefined ? String(b.notes) : existing.notes,
      id,
    ]
  );

  if (nextStatus !== existing.status) {
    await queryRun(
      `INSERT INTO case_activities (case_id, user_id, activity_type, summary)
       VALUES (?, ?, 'status_change', ?)`,
      [id, req.user.id, `Status changed from ${existing.status} to ${nextStatus}`]
    );
  }
  if (b.settlement_status !== undefined && nextSettlementStatus !== (existing.settlement_status || '')) {
    await queryRun(
      `INSERT INTO case_activities (case_id, user_id, activity_type, summary)
       VALUES (?, ?, 'note', ?)`,
      [id, req.user.id, `Settlement ${nextSettlementStatus}${b.settlement_amount ? ` (₹${b.settlement_amount})` : ''}`]
    );
  }

  const updated = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [id]);
  res.json({ case: updated });
}));

// DELETE /api/cases/:id — Owner permanently deletes a single loan case
router.delete('/:id', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet('SELECT id, loan_account_no, borrower_name FROM loan_cases WHERE id = ?', [id]);
  if (!existing) {
    return res.status(404).json({ error: 'Loan case not found' });
  }
  await queryRun('DELETE FROM loan_cases WHERE id = ?', [id]);
  res.json({ message: `Loan ID ${existing.loan_account_no} deleted permanently`, deletedId: id });
}));

// POST /api/cases/:id/activities — log CRM call, note, or follow-up
router.post('/:id/activities', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Case not found' });

  if (!(await canAccessCase(req.user, existing))) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const { activity_type, summary, details, next_followup_date, status, ptp_date, ptp_amount } = req.body || {};
  if (!summary || !String(summary).trim()) {
    return res.status(400).json({ error: 'Activity summary is required' });
  }

  const info = await queryInsert(
    `INSERT INTO case_activities (case_id, user_id, activity_type, summary, details)
     VALUES (?, ?, ?, ?, ?)`,
    [id, req.user.id, String(activity_type || 'note'), String(summary).trim(), String(details || '').trim()]
  );

  if (next_followup_date || status || ptp_date) {
    await queryRun(
      `UPDATE loan_cases SET
        next_followup_date = COALESCE(?, next_followup_date),
        status = COALESCE(?, status),
        ptp_date = COALESCE(?, ptp_date),
        ptp_amount = COALESCE(?, ptp_amount),
        updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        next_followup_date || null,
        status || null,
        ptp_date || null,
        ptp_amount ? Number(ptp_amount) : null,
        id,
      ]
    );
  }

  const created = await queryGet(
    `SELECT ca.*, u.full_name AS user_name, u.agent_code, u.role
     FROM case_activities ca
     LEFT JOIN users u ON u.id = ca.user_id
     WHERE ca.id = ?`,
    [info.lastInsertRowid]
  );

  res.status(201).json({ activity: created });
}));

module.exports = router;
