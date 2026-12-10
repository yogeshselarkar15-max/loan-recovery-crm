import React, { useEffect, useState } from 'react';
import {
  Upload,
  Plus,
  Download,
  UserCheck,
  Wand2,
  X,
  Phone,
  MapPin,
  FileSpreadsheet,
  MessageSquarePlus,
  BadgeIndianRupee,
} from 'lucide-react';
import { apiRequest, downloadWithAuth, formatCurrency, formatDateTime } from '../api';

const STATUS_BADGES = {
  New: 'badge-gray',
  Assigned: 'badge-blue',
  Visited: 'badge-blue',
  PTP: 'badge-amber',
  Collected: 'badge-green',
  Closed: 'badge-green',
  'Door Locked': 'badge-amber',
  Shifted: 'badge-red',
  'Not Traceable': 'badge-red',
  Refused: 'badge-red',
};

export default function CasesTab({ user }) {
  const isOwner = user.role === 'admin' || user.role === 'owner';

  const [cases, setCases] = useState([]);
  const [agents, setAgents] = useState([]);
  const [tls, setTls] = useState([]);
  const [filtersMeta, setFiltersMeta] = useState({ banks: [], buckets: [], zones: [], statuses: [] });
  const [summary, setSummary] = useState({ total_cases: 0, total_overdue: 0, total_collected: 0 });

  const [filters, setFilters] = useState({
    search: '',
    bank_nbfc: '',
    bucket_dpd: '',
    area_zone: '',
    status: '',
    assigned_tl_id: '',
    assigned_agent_id: '',
    settlement_status: '',
    ptp_filter: '',
  });

  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkTlId, setBulkTlId] = useState('');
  const [bulkAgentId, setBulkAgentId] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importBatch, setImportBatch] = useState('');
  const [importTlId, setImportTlId] = useState('');
  const [autoAssignImport, setAutoAssignImport] = useState(false);
  const [importing, setImporting] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [newCase, setNewCase] = useState({
    loan_account_no: '',
    borrower_name: '',
    phone: '',
    address: '',
    city: '',
    pincode: '',
    area_zone: '',
    bank_nbfc: '',
    product_type: 'Personal Loan',
    dpd_days: 30,
    emi_amount: '',
    overdue_amount: '',
    total_outstanding: '',
    assigned_tl_id: '',
    assigned_agent_id: '',
  });

  const [detailData, setDetailData] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [noteType, setNoteType] = useState('call');
  const [noteFollowup, setNoteFollowup] = useState('');
  const [settlementAmt, setSettlementAmt] = useState('');
  const [settlementState, setSettlementState] = useState('');
  const [lightboxImg, setLightboxImg] = useState('');

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      qs.set('limit', '150');

      const [casesRes, metaRes, agentsRes] = await Promise.all([
        apiRequest(`/api/cases?${qs.toString()}`),
        apiRequest('/api/cases/filters'),
        apiRequest('/api/agents'),
      ]);
      setCases(casesRes.cases);
      setSummary(casesRes.summary);
      setFiltersMeta(metaRes);
      setAgents(agentsRes.agents || []);
      setTls(agentsRes.tls || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [filters]);

  function toggleSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    if (selectedIds.length === cases.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(cases.map((c) => c.id));
    }
  }

  async function handleBulkAssignAgent() {
    if (!selectedIds.length) return;
    setError('');
    setBanner('');
    try {
      const res = await apiRequest('/api/cases/bulk-assign', {
        method: 'POST',
        body: { case_ids: selectedIds, agent_id: bulkAgentId || null },
      });
      setBanner(res.message);
      setSelectedIds([]);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleBulkAssignTl() {
    if (!selectedIds.length || !isOwner) return;
    setError('');
    setBanner('');
    try {
      const res = await apiRequest('/api/cases/bulk-assign', {
        method: 'POST',
        body: { case_ids: selectedIds, tl_id: bulkTlId || null },
      });
      setBanner(res.message);
      setSelectedIds([]);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAutoAssignZone() {
    setError('');
    setBanner('');
    try {
      const res = await apiRequest('/api/cases/bulk-assign', {
        method: 'POST',
        body: { case_ids: selectedIds.length ? selectedIds : undefined, auto_assign_by_zone: true },
      });
      setBanner(res.message);
      setSelectedIds([]);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleImportSubmit(e) {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      if (importBatch) fd.append('batch_name', importBatch);
      if (isOwner && importTlId) fd.append('assigned_tl_id', importTlId);
      fd.append('auto_assign_by_zone', String(autoAssignImport));
      const res = await apiRequest('/api/cases/import', { method: 'POST', body: fd });
      setBanner(`Import done: ${res.inserted} added, ${res.updated} updated, ${res.skipped} skipped.`);
      setShowImport(false);
      setImportFile(null);
      setImportBatch('');
      setImportTlId('');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }

  async function handleCreateCase(e) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/cases', { method: 'POST', body: newCase });
      setBanner(`Case ${newCase.loan_account_no} created.`);
      setShowAdd(false);
      setNewCase({
        loan_account_no: '',
        borrower_name: '',
        phone: '',
        address: '',
        city: '',
        pincode: '',
        area_zone: '',
        bank_nbfc: '',
        product_type: 'Personal Loan',
        dpd_days: 30,
        emi_amount: '',
        overdue_amount: '',
        total_outstanding: '',
        assigned_tl_id: '',
        assigned_agent_id: '',
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openCaseDetail(id) {
    try {
      const res = await apiRequest(`/api/cases/${id}`);
      setDetailData(res);
      setSettlementAmt(res.case.settlement_amount ? String(res.case.settlement_amount) : '');
      setSettlementState(res.case.settlement_status || '');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAddActivity(e) {
    e.preventDefault();
    if (!detailData || !noteText.trim()) return;
    try {
      await apiRequest(`/api/cases/${detailData.case.id}/activities`, {
        method: 'POST',
        body: {
          activity_type: noteType,
          summary: noteText.trim(),
          next_followup_date: noteFollowup || undefined,
        },
      });
      setNoteText('');
      setNoteFollowup('');
      await openCaseDetail(detailData.case.id);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleQuickAssignSingle(caseId, field, val) {
    try {
      await apiRequest(`/api/cases/${caseId}`, {
        method: 'PATCH',
        body: {
          [field]: val ? Number(val) : null,
          status: val ? 'Assigned' : undefined,
        },
      });
      await openCaseDetail(caseId);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveSettlement(e) {
    e.preventDefault();
    if (!detailData) return;
    try {
      await apiRequest(`/api/cases/${detailData.case.id}`, {
        method: 'PATCH',
        body: {
          settlement_amount: settlementAmt ? Number(settlementAmt) : null,
          settlement_status: settlementState,
        },
      });
      setBanner('Settlement status updated.');
      await openCaseDetail(detailData.case.id);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  function handleExport() {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    downloadWithAuth(`/api/cases/export?${qs.toString()}`, 'segregated_loan_cases.xlsx');
  }

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-group">
          <span className="badge badge-blue">Cases: {summary.total_cases}</span>
          <span className="badge badge-amber">Overdue: {formatCurrency(summary.total_overdue)}</span>
          <span className="badge badge-green">Collected: {formatCurrency(summary.total_collected)}</span>
        </div>
        <div className="toolbar-group">
          <button className="btn btn-outline" onClick={() => downloadWithAuth('/api/cases/template', 'loan_recovery_template.xlsx')}>
            <FileSpreadsheet size={15} /> Sample Excel
          </button>
          <button className="btn btn-outline" onClick={handleExport}>
            <Download size={15} /> Export Filtered
          </button>
          <button className="btn btn-outline" onClick={() => setShowAdd(true)}>
            <Plus size={15} /> Add Case
          </button>
          <button className="btn btn-primary" onClick={() => setShowImport(true)}>
            <Upload size={15} /> Upload Excel / CSV
          </button>
        </div>
      </div>

      {banner && <div className="success-box">{banner}</div>}
      {error && <div className="error-box">{error}</div>}

      {/* Data Segregation Bar */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase' }}>
          Segregate & Filter Data (Bank / Bucket / Area / TL / Agent / Settlement / PTP)
        </div>
        <div className="filter-bar">
          <input
            className="input"
            placeholder="Search LAN, Name, Phone, Pincode..."
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
          <select className="select" value={filters.bank_nbfc} onChange={(e) => setFilters({ ...filters, bank_nbfc: e.target.value })}>
            <option value="">All Banks / NBFCs</option>
            {filtersMeta.banks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select className="select" value={filters.bucket_dpd} onChange={(e) => setFilters({ ...filters, bucket_dpd: e.target.value })}>
            <option value="">All DPD Buckets</option>
            {filtersMeta.buckets.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select className="select" value={filters.area_zone} onChange={(e) => setFilters({ ...filters, area_zone: e.target.value })}>
            <option value="">All Areas / Zones</option>
            {filtersMeta.zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
          <select className="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">All Statuses</option>
            {filtersMeta.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {isOwner && (
            <select className="select" value={filters.assigned_tl_id} onChange={(e) => setFilters({ ...filters, assigned_tl_id: e.target.value })}>
              <option value="">All Team Leaders</option>
              <option value="unassigned">Unassigned TL</option>
              {tls.map((t) => <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>)}
            </select>
          )}
          <select className="select" value={filters.assigned_agent_id} onChange={(e) => setFilters({ ...filters, assigned_agent_id: e.target.value })}>
            <option value="">All Agents</option>
            <option value="unassigned">Unassigned Agent</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.full_name} ({a.agent_code})</option>)}
          </select>
          <select className="select" value={filters.settlement_status} onChange={(e) => setFilters({ ...filters, settlement_status: e.target.value })}>
            <option value="">All Settlements</option>
            <option value="Proposed">Settlement Proposed</option>
            <option value="Approved">Settlement Approved</option>
            <option value="Settled">Settled</option>
          </select>
          <select className="select" value={filters.ptp_filter} onChange={(e) => setFilters({ ...filters, ptp_filter: e.target.value })}>
            <option value="">All PTP Dates</option>
            <option value="today">PTP Due Today</option>
            <option value="overdue">Overdue PTP</option>
            <option value="upcoming">Upcoming PTP</option>
          </select>
          <button
            className="btn btn-outline"
            onClick={() => setFilters({ search: '', bank_nbfc: '', bucket_dpd: '', area_zone: '', status: '', assigned_tl_id: '', assigned_agent_id: '', settlement_status: '', ptp_filter: '' })}
          >
            Clear Filters
          </button>
        </div>

        {/* Bulk Segregation & Assignment Toolbar */}
        <div className="toolbar" style={{ marginBottom: 0, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          <div className="toolbar-group">
            <span style={{ fontSize: 13, fontWeight: 600 }}>{selectedIds.length} selected</span>

            {isOwner && (
              <>
                <select className="select" style={{ width: 190 }} value={bulkTlId} onChange={(e) => setBulkTlId(e.target.value)}>
                  <option value="">-- Assign to TL --</option>
                  {tls.filter((t) => t.is_active).map((t) => (
                    <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                  ))}
                </select>
                <button className="btn btn-outline btn-sm" disabled={!selectedIds.length} onClick={handleBulkAssignTl}>
                  Assign TL
                </button>
              </>
            )}

            <select className="select" style={{ width: 210 }} value={bulkAgentId} onChange={(e) => setBulkAgentId(e.target.value)}>
              <option value="">-- Assign to Agent --</option>
              {agents.filter((a) => a.is_active).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name} ({a.agent_code}) - {a.assigned_zone || 'Any'}
                </option>
              ))}
            </select>
            <button className="btn btn-primary btn-sm" disabled={!selectedIds.length} onClick={handleBulkAssignAgent}>
              <UserCheck size={14} /> Assign Agent
            </button>
          </div>
          <button className="btn btn-success btn-sm" onClick={handleAutoAssignZone}>
            <Wand2 size={14} /> Auto-Assign by Zone
          </button>
        </div>
      </div>

      {/* Cases Table */}
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    checked={cases.length > 0 && selectedIds.length === cases.length}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th>Loan Account / Borrower</th>
                <th>Bank & Bucket</th>
                <th>Area / Address</th>
                <th>Overdue / Collected</th>
                <th>Status & PTP</th>
                <th>TL & Assigned Agent</th>
                <th>Visits</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8}>Loading cases...</td></tr>
              ) : cases.length === 0 ? (
                <tr><td colSpan={8} style={{ color: 'var(--text-muted)' }}>No cases match your filters.</td></tr>
              ) : cases.map((c) => (
                <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => openCaseDetail(c.id)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(c.id)}
                      onChange={() => toggleSelect(c.id)}
                    />
                  </td>
                  <td>
                    <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{c.borrower_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.loan_account_no} · {c.phone}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c.bank_nbfc || '—'}</div>
                    <span className="badge badge-blue">{c.bucket_dpd} ({c.dpd_days}d)</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c.area_zone || c.city || '—'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', maxWidth: 200, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {c.address} {c.pincode}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{formatCurrency(c.overdue_amount)}</div>
                    <div style={{ fontSize: 11, color: 'var(--success)' }}>Paid: {formatCurrency(c.total_collected)}</div>
                  </td>
                  <td>
                    <span className={`badge ${STATUS_BADGES[c.status] || 'badge-gray'}`}>{c.status}</span>
                    {c.settlement_status && (
                      <div style={{ fontSize: 11, color: 'var(--primary)', fontWeight: 600 }}>
                        Settle: {c.settlement_status}
                      </div>
                    )}
                    {c.ptp_date && (
                      <div style={{ fontSize: 11, color: 'var(--warning)', marginTop: 2 }}>PTP: {c.ptp_date}</div>
                    )}
                  </td>
                  <td>
                    {c.assigned_tl_name && (
                      <div style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 600 }}>
                        TL: {c.assigned_tl_name}
                      </div>
                    )}
                    {c.assigned_agent_name ? (
                      <div>
                        <div style={{ fontWeight: 600 }}>{c.assigned_agent_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.assigned_agent_code}</div>
                      </div>
                    ) : (
                      <span className="badge badge-gray">Unassigned</span>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-gray">{c.visit_count || 0}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Upload Excel/CSV Modal */}
      {showImport && (
        <div className="modal-backdrop" onClick={() => setShowImport(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>Bulk Upload Loan Recovery Data</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setShowImport(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleImportSubmit}>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Excel (.xlsx / .xls) or CSV File</label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="input"
                  onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                  required
                />
              </div>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Batch Name (Optional)</label>
                <input
                  className="input"
                  value={importBatch}
                  onChange={(e) => setImportBatch(e.target.value)}
                  placeholder="HDFC Dec Portfolio"
                />
              </div>
              {isOwner && (
                <div className="form-field" style={{ marginBottom: 12 }}>
                  <label>Assign Entire Batch to Team Leader (Optional)</label>
                  <select className="select" value={importTlId} onChange={(e) => setImportTlId(e.target.value)}>
                    <option value="">Keep Unassigned / Use Agent Code</option>
                    {tls.filter((t) => t.is_active).map((t) => (
                      <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                    ))}
                  </select>
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 16, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoAssignImport}
                  onChange={(e) => setAutoAssignImport(e.target.checked)}
                />
                Automatically assign cases to agents matching Area / Zone
              </label>
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <button type="button" className="btn btn-outline" onClick={() => downloadWithAuth('/api/cases/template', 'loan_recovery_template.xlsx')}>
                  Download Sample Template
                </button>
                <button type="submit" className="btn btn-primary" disabled={importing}>
                  {importing ? 'Importing...' : 'Upload & Segregate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Add Case Modal */}
      {showAdd && (
        <div className="modal-backdrop" onClick={() => setShowAdd(false)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>Add Loan Recovery Case</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setShowAdd(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleCreateCase}>
              <div className="form-grid">
                <div className="form-field">
                  <label>Loan Account No (LAN) *</label>
                  <input className="input" required value={newCase.loan_account_no} onChange={(e) => setNewCase({ ...newCase, loan_account_no: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Borrower Name *</label>
                  <input className="input" required value={newCase.borrower_name} onChange={(e) => setNewCase({ ...newCase, borrower_name: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Phone</label>
                  <input className="input" value={newCase.phone} onChange={(e) => setNewCase({ ...newCase, phone: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Bank / NBFC Portfolio</label>
                  <input className="input" value={newCase.bank_nbfc} onChange={(e) => setNewCase({ ...newCase, bank_nbfc: e.target.value })} placeholder="HDFC Bank / Bajaj" />
                </div>
                <div className="form-field">
                  <label>Area / Zone</label>
                  <input className="input" value={newCase.area_zone} onChange={(e) => setNewCase({ ...newCase, area_zone: e.target.value })} placeholder="South Zone" />
                </div>
                <div className="form-field">
                  <label>City & Pincode</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="input" placeholder="City" value={newCase.city} onChange={(e) => setNewCase({ ...newCase, city: e.target.value })} />
                    <input className="input" placeholder="Pincode" value={newCase.pincode} onChange={(e) => setNewCase({ ...newCase, pincode: e.target.value })} />
                  </div>
                </div>
                <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                  <label>Full Address</label>
                  <input className="input" value={newCase.address} onChange={(e) => setNewCase({ ...newCase, address: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>DPD Days</label>
                  <input type="number" className="input" value={newCase.dpd_days} onChange={(e) => setNewCase({ ...newCase, dpd_days: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Overdue Amount (₹)</label>
                  <input type="number" className="input" value={newCase.overdue_amount} onChange={(e) => setNewCase({ ...newCase, overdue_amount: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Total Outstanding (₹)</label>
                  <input type="number" className="input" value={newCase.total_outstanding} onChange={(e) => setNewCase({ ...newCase, total_outstanding: e.target.value })} />
                </div>
                {isOwner && (
                  <div className="form-field">
                    <label>Assign to Team Leader (TL)</label>
                    <select className="select" value={newCase.assigned_tl_id} onChange={(e) => setNewCase({ ...newCase, assigned_tl_id: e.target.value })}>
                      <option value="">Unassigned</option>
                      {tls.filter((t) => t.is_active).map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="form-field">
                  <label>Assign to Agent</label>
                  <select className="select" value={newCase.assigned_agent_id} onChange={(e) => setNewCase({ ...newCase, assigned_agent_id: e.target.value })}>
                    <option value="">Unassigned</option>
                    {agents.filter((a) => a.is_active).map((a) => (
                      <option key={a.id} value={a.id}>{a.full_name} ({a.agent_code})</option>
                    ))}
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowAdd(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Case</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Case Detail & CRM / Settlement Drawer */}
      {detailData && (
        <div className="drawer-backdrop" onClick={() => setDetailData(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <div>
                <h3 style={{ margin: 0 }}>{detailData.case.borrower_name}</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {detailData.case.loan_account_no} · {detailData.case.bank_nbfc} · Bucket {detailData.case.bucket_dpd}
                </div>
              </div>
              <button className="btn btn-outline btn-sm" onClick={() => setDetailData(null)}><X size={15} /></button>
            </div>

            <div className="card" style={{ marginBottom: 14, background: 'var(--surface-muted)' }}>
              <div className="form-grid" style={{ gap: 8, fontSize: 13 }}>
                <div><strong>Phone:</strong> <a href={`tel:${detailData.case.phone}`}><Phone size={12} /> {detailData.case.phone || '—'}</a></div>
                <div><strong>Overdue:</strong> {formatCurrency(detailData.case.overdue_amount)}</div>
                <div><strong>Total POS:</strong> {formatCurrency(detailData.case.total_outstanding)}</div>
                <div><strong>Collected:</strong> <span style={{ color: 'var(--success)', fontWeight: 700 }}>{formatCurrency(detailData.case.total_collected)}</span></div>
                <div style={{ gridColumn: '1 / -1' }}><strong>Address:</strong> {detailData.case.address}, {detailData.case.city} {detailData.case.pincode} ({detailData.case.area_zone})</div>
              </div>

              <div className="form-grid" style={{ marginTop: 12 }}>
                {isOwner && (
                  <div className="form-field">
                    <label>Team Leader (TL)</label>
                    <select
                      className="select"
                      value={detailData.case.assigned_tl_id || ''}
                      onChange={(e) => handleQuickAssignSingle(detailData.case.id, 'assigned_tl_id', e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {tls.filter((t) => t.is_active).map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="form-field">
                  <label>Assigned Field Agent</label>
                  <select
                    className="select"
                    value={detailData.case.assigned_agent_id || ''}
                    onChange={(e) => handleQuickAssignSingle(detailData.case.id, 'assigned_agent_id', e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {agents.filter((a) => a.is_active).map((a) => (
                      <option key={a.id} value={a.id}>{a.full_name} ({a.agent_code})</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* LOS Settlement Proposal / Approval */}
            <form onSubmit={handleSaveSettlement} className="card" style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <BadgeIndianRupee size={15} /> Settlement Proposal & Approval
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="number"
                  className="input"
                  placeholder="Settlement Amount (₹)"
                  value={settlementAmt}
                  onChange={(e) => setSettlementAmt(e.target.value)}
                />
                <select className="select" value={settlementState} onChange={(e) => setSettlementState(e.target.value)}>
                  <option value="">None</option>
                  <option value="Proposed">Proposed (By TL)</option>
                  {isOwner && <option value="Approved">Approved (Owner)</option>}
                  {isOwner && <option value="Settled">Settled (Owner)</option>}
                </select>
                <button className="btn btn-outline" type="submit">Save</button>
              </div>
            </form>

            {/* Add CRM Call / Follow-up Note */}
            <form onSubmit={handleAddActivity} className="card" style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <MessageSquarePlus size={15} /> Log CRM Call / Note / Follow-up
              </div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <select className="select" style={{ width: 130 }} value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                  <option value="call">Call Log</option>
                  <option value="note">CRM Note</option>
                  <option value="followup">Follow-up</option>
                </select>
                <input
                  type="date"
                  className="input"
                  style={{ width: 160 }}
                  value={noteFollowup}
                  onChange={(e) => setNoteFollowup(e.target.value)}
                  title="Next follow-up date"
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  placeholder="e.g., Called borrower, promised payment on Friday..."
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                />
                <button className="btn btn-primary" type="submit">Add</button>
              </div>
            </form>

            {/* Field Visits with Geotagged Photos & Receipts */}
            <h4 style={{ margin: '12px 0 8px' }}>Field Visits & Photo Proofs ({detailData.visits.length})</h4>
            {detailData.visits.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>No field visits logged yet.</div>
            ) : detailData.visits.map((v) => (
              <div key={v.id} className="card" style={{ marginBottom: 10, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <span className="badge badge-blue">{v.visit_status}</span>{' '}
                    <strong style={{ fontSize: 13 }}>{v.agent_name} ({v.agent_code})</strong>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{formatDateTime(v.visited_at)}</div>
                    {v.collected_amount > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--success)', fontWeight: 700 }}>
                        Collected: {formatCurrency(v.collected_amount)} ({v.payment_mode || 'Cash/UPI'}) {v.receipt_no ? `· ${v.receipt_no}` : ''}
                      </div>
                    )}
                    {v.ptp_date && <div style={{ fontSize: 12, color: 'var(--warning)' }}>PTP: {v.ptp_date} {v.ptp_amount ? `(${formatCurrency(v.ptp_amount)})` : ''}</div>}
                    {v.remarks && <div style={{ fontSize: 12, marginTop: 4 }}>{v.remarks}</div>}
                    {v.latitude && v.longitude && (
                      <a
                        href={`https://maps.google.com/?q=${v.latitude},${v.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: 12, color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4 }}
                      >
                        <MapPin size={12} /> {v.latitude.toFixed(5)}, {v.longitude.toFixed(5)}
                      </a>
                    )}
                  </div>
                  {v.photo_path && (
                    <img
                      src={v.photo_path}
                      alt="Visit Proof"
                      className="visit-thumb"
                      style={{ width: 76, height: 76 }}
                      onClick={() => setLightboxImg(v.photo_path)}
                    />
                  )}
                </div>
              </div>
            ))}

            {/* CRM Timeline */}
            <h4 style={{ margin: '14px 0 8px' }}>CRM Activity Timeline</h4>
            {detailData.activities.map((a) => (
              <div key={a.id} style={{ borderLeft: '2px solid var(--border)', paddingLeft: 10, marginBottom: 10, fontSize: 12 }}>
                <div style={{ fontWeight: 600 }}>{a.summary}</div>
                {a.details && <div style={{ color: 'var(--text-muted)' }}>{a.details}</div>}
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {a.user_name || 'System'} · {formatDateTime(a.created_at)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {lightboxImg && (
        <div className="modal-backdrop" onClick={() => setLightboxImg('')}>
          <img src={lightboxImg} alt="Visit Proof Full" style={{ maxWidth: '90vw', maxHeight: '90vh', borderRadius: 10 }} />
        </div>
      )}
    </div>
  );
}
