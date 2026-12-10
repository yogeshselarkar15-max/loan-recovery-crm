const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const { queryAll, queryGet, queryInsert, queryRun, sqlDate, sqlToday } = require('../db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');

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

function buildCaseFilterWhere(query, user) {
  const clauses = [];
  const params = [];

  if (user.role === 'agent') {
    clauses.push('lc.assigned_agent_id = ?');
    params.push(user.id);
  } else if (query.assigned_agent_id) {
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

// GET /api/cases/filters — distinct values for segregation dropdowns
router.get('/filters', authenticate, asyncHandler(async (req, res) => {
  const agentClause = req.user.role === 'agent' ? 'WHERE assigned_agent_id = ?' : '';
  const agentParams = req.user.role === 'agent' ? [req.user.id] : [];

  const distinctCol = async (col) => {
    const rows = await queryAll(
      `SELECT DISTINCT ${col} AS val FROM loan_cases ${agentClause ? `${agentClause} AND` : 'WHERE'} ${col} IS NOT NULL AND ${col} != '' ORDER BY ${col} ASC`,
      agentParams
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
router.get('/template', authenticate, requireAdmin, (req, res) => {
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
            lc.ptp_date, lc.ptp_amount, lc.next_followup_date, lc.last_visit_at,
            u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name
     FROM loan_cases lc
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
    `SELECT lc.*, u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name, u.phone AS assigned_agent_phone,
            (SELECT COUNT(*) FROM visits v WHERE v.case_id = lc.id) AS visit_count
     FROM loan_cases lc
     LEFT JOIN users u ON u.id = lc.assigned_agent_id
     ${whereSql}
     ORDER BY
       CASE WHEN ${ptpDateSql} = ${sqlToday()} THEN 0 ELSE 1 END,
       lc.overdue_amount DESC,
       lc.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  res.json({
    cases,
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
    },
  });
}));

// POST /api/cases — manual single case creation
router.post('/', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  if (!b.loan_account_no || !b.borrower_name) {
    return res.status(400).json({ error: 'Loan account number and borrower name are required' });
  }

  const loanNo = String(b.loan_account_no).trim();
  const existing = await queryGet('SELECT id FROM loan_cases WHERE loan_account_no = ?', [loanNo]);
  if (existing) {
    return res.status(409).json({ error: `Case with Loan Account No "${loanNo}" already exists` });
  }

  const agentId = b.assigned_agent_id ? Number(b.assigned_agent_id) : null;
  const status = b.status || (agentId ? 'Assigned' : 'New');
  const dpd = Number(b.dpd_days) || 0;
  const bucket = computeBucket(dpd, b.bucket_dpd);

  const info = await queryInsert(
    `INSERT INTO loan_cases (
      loan_account_no, borrower_name, phone, alt_phone, address, city, pincode, area_zone,
      bank_nbfc, product_type, bucket_dpd, dpd_days, emi_amount, overdue_amount,
      total_outstanding, status, assigned_agent_id, next_followup_date, batch_name, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    [caseId, req.user.id, agentId ? `Assigned to agent #${agentId}` : 'Unassigned']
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

// POST /api/cases/import — bulk Excel/CSV import with automatic segregation fields
router.post('/import', authenticate, requireAdmin, upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload an Excel (.xlsx/.xls) or CSV file' });
  }

  const batchName = String(req.body.batch_name || req.file.originalname || `Batch-${new Date().toISOString().slice(0, 10)}`).trim();
  const autoAssignByZone = req.body.auto_assign_by_zone === 'true' || req.body.auto_assign_by_zone === true;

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

  const agents = await queryAll("SELECT id, agent_code, username, assigned_zone FROM users WHERE role = 'agent' AND is_active = 1");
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

    const loanNo = pickField(norm, ['loanaccountno', 'loanno', 'lan', 'accountno', 'loanid', 'caseid', 'agreementno']);
    const borrowerName = pickField(norm, ['borrowername', 'customername', 'name', 'clientname', 'applicantname']);

    if (!loanNo || !borrowerName) {
      skipped++;
      if (errors.length < 10) {
        errors.push(`Row ${idx + 2}: Missing loan_account_no or borrower_name`);
      }
      continue;
    }

    const phone = pickField(norm, ['phone', 'mobile', 'mobileno', 'phonenumber', 'contact']);
    const altPhone = pickField(norm, ['altphone', 'alternateno', 'altmobile', 'secondaryphone']);
    const address = pickField(norm, ['address', 'fulladdress', 'residenceaddress', 'location']);
    const city = pickField(norm, ['city', 'town', 'district']);
    const pincode = pickField(norm, ['pincode', 'pin', 'zipcode', 'postalcode']);
    const areaZone = pickField(norm, ['areazone', 'zone', 'area', 'locality', 'branch', 'territory']) || city;
    const bankNbfc = pickField(norm, ['banknbfc', 'bank', 'nbfc', 'portfolio', 'lender', 'client']);
    const productType = pickField(norm, ['producttype', 'product', 'loantype', 'scheme']) || 'Personal Loan';
    const dpdDays = Number(pickField(norm, ['dpddays', 'dpd', 'overduedays'])) || 0;
    const bucketDpd = computeBucket(dpdDays, pickField(norm, ['bucketdpd', 'bucket', 'dpdbucket']));
    const emiAmount = Number(pickField(norm, ['emiamount', 'emi', 'installment'])) || 0;
    const overdueAmount = Number(pickField(norm, ['overdueamount', 'overdue', 'totaloverdue', 'dueamount'])) || 0;
    const totalOutstanding = Number(pickField(norm, ['totaloutstanding', 'outstanding', 'pos', 'principaloutstanding'])) || overdueAmount;
    const agentCodeRaw = pickField(norm, ['assignedagentcode', 'agentcode', 'agentid', 'agent']);

    let assignedAgentId = null;
    if (agentCodeRaw && agentByCode.has(agentCodeRaw.toLowerCase())) {
      assignedAgentId = agentByCode.get(agentCodeRaw.toLowerCase()).id;
    } else if (autoAssignByZone && areaZone) {
      const matched = agents.find(
        (a) => a.assigned_zone && (areaZone.toLowerCase().includes(a.assigned_zone.toLowerCase()) || a.assigned_zone.toLowerCase().includes(areaZone.toLowerCase()))
      );
      if (matched) assignedAgentId = matched.id;
    }

    const existing = await queryGet('SELECT id FROM loan_cases WHERE loan_account_no = ?', [loanNo]);
    if (existing) {
      await queryRun(
        `UPDATE loan_cases SET
          borrower_name = ?, phone = ?, alt_phone = ?, address = ?, city = ?, pincode = ?, area_zone = ?,
          bank_nbfc = ?, product_type = ?, bucket_dpd = ?, dpd_days = ?, emi_amount = ?, overdue_amount = ?,
          total_outstanding = ?, assigned_agent_id = COALESCE(?, assigned_agent_id), batch_name = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          borrowerName, phone, altPhone, address, city, pincode, areaZone,
          bankNbfc, productType, bucketDpd, dpdDays, emiAmount, overdueAmount,
          totalOutstanding, assignedAgentId, batchName, existing.id,
        ]
      );
      updated++;
    } else {
      const status = assignedAgentId ? 'Assigned' : 'New';
      await queryRun(
        `INSERT INTO loan_cases (
          loan_account_no, borrower_name, phone, alt_phone, address, city, pincode, area_zone,
          bank_nbfc, product_type, bucket_dpd, dpd_days, emi_amount, overdue_amount,
          total_outstanding, status, assigned_agent_id, batch_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loanNo, borrowerName, phone, altPhone, address, city, pincode, areaZone,
          bankNbfc, productType, bucketDpd, dpdDays, emiAmount, overdueAmount,
          totalOutstanding, status, assignedAgentId, batchName,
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

// POST /api/cases/bulk-assign — assign selected cases to an agent OR auto-assign by zone
router.post('/bulk-assign', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { case_ids, agent_id, auto_assign_by_zone } = req.body || {};

  if (auto_assign_by_zone) {
    const agents = await queryAll("SELECT id, agent_code, full_name, assigned_zone FROM users WHERE role = 'agent' AND is_active = 1 AND assigned_zone != ''");
    const targetCases = Array.isArray(case_ids) && case_ids.length
      ? await queryAll(
          `SELECT id, area_zone, city, pincode FROM loan_cases WHERE id IN (${case_ids.map(() => '?').join(',')})`,
          case_ids.map(Number)
        )
      : await queryAll('SELECT id, area_zone, city, pincode FROM loan_cases WHERE assigned_agent_id IS NULL');

    let assignedCount = 0;
    for (const c of targetCases) {
      const haystack = `${c.area_zone} ${c.city} ${c.pincode}`.toLowerCase();
      const matched = agents.find((a) => {
        const zones = a.assigned_zone.split(',').map((z) => z.trim().toLowerCase()).filter(Boolean);
        return zones.some((z) => haystack.includes(z));
      });
      if (matched) {
        await queryRun(
          "UPDATE loan_cases SET assigned_agent_id = ?, status = CASE WHEN status = 'New' THEN 'Assigned' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [matched.id, c.id]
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

  const targetAgentId = agent_id ? Number(agent_id) : null;
  let agentLabel = 'Unassigned';
  if (targetAgentId) {
    const agent = await queryGet("SELECT id, full_name, agent_code FROM users WHERE id = ? AND role = 'agent'", [targetAgentId]);
    if (!agent) return res.status(404).json({ error: 'Target agent not found' });
    agentLabel = `${agent.full_name} (${agent.agent_code})`;
  }

  const cleanIds = case_ids.map(Number).filter(Number.isFinite);
  const placeholders = cleanIds.map(() => '?').join(',');

  if (targetAgentId) {
    await queryRun(
      `UPDATE loan_cases SET assigned_agent_id = ?, status = CASE WHEN status = 'New' THEN 'Assigned' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      [targetAgentId, ...cleanIds]
    );
  } else {
    await queryRun(
      `UPDATE loan_cases SET assigned_agent_id = NULL, status = CASE WHEN status = 'Assigned' THEN 'New' ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders})`,
      cleanIds
    );
  }

  for (const cid of cleanIds) {
    await queryRun(
      "INSERT INTO case_activities (case_id, user_id, activity_type, summary) VALUES (?, ?, 'assignment', ?)",
      [cid, req.user.id, targetAgentId ? `Assigned to ${agentLabel}` : 'Unassigned by Admin']
    );
  }

  res.json({ message: `Updated ${cleanIds.length} cases`, count: cleanIds.length });
}));

// GET /api/cases/:id — single case detail with visits & CRM activity timeline
router.get('/:id', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const loanCase = await queryGet(
    `SELECT lc.*, u.agent_code AS assigned_agent_code, u.full_name AS assigned_agent_name, u.phone AS assigned_agent_phone
     FROM loan_cases lc
     LEFT JOIN users u ON u.id = lc.assigned_agent_id
     WHERE lc.id = ?`,
    [id]
  );

  if (!loanCase) {
    return res.status(404).json({ error: 'Case not found' });
  }
  if (req.user.role === 'agent' && loanCase.assigned_agent_id !== req.user.id) {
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

// PATCH /api/cases/:id — update case status, follow-up, notes, or assigned agent
router.patch('/:id', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Case not found' });

  if (req.user.role === 'agent' && existing.assigned_agent_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const b = req.body || {};
  const nextAgentId = req.user.role === 'admin' && b.assigned_agent_id !== undefined
    ? (b.assigned_agent_id ? Number(b.assigned_agent_id) : null)
    : existing.assigned_agent_id;

  const nextStatus = b.status !== undefined ? String(b.status) : existing.status;

  await queryRun(
    `UPDATE loan_cases SET
      status = ?,
      assigned_agent_id = ?,
      next_followup_date = ?,
      ptp_date = ?,
      ptp_amount = ?,
      notes = ?,
      updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextStatus,
      nextAgentId,
      b.next_followup_date !== undefined ? (b.next_followup_date || null) : existing.next_followup_date,
      b.ptp_date !== undefined ? (b.ptp_date || null) : existing.ptp_date,
      b.ptp_amount !== undefined ? (b.ptp_amount ? Number(b.ptp_amount) : null) : existing.ptp_amount,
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

  const updated = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [id]);
  res.json({ case: updated });
}));

// POST /api/cases/:id/activities — log CRM call, note, or follow-up
router.post('/:id/activities', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await queryGet('SELECT * FROM loan_cases WHERE id = ?', [id]);
  if (!existing) return res.status(404).json({ error: 'Case not found' });

  if (req.user.role === 'agent' && existing.assigned_agent_id !== req.user.id) {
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
