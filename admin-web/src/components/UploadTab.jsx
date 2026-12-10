import React, { useEffect, useState } from 'react';
import { Upload, FileSpreadsheet, Plus, CheckCircle2 } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../api';

export default function UploadTab({ user, onNavigate }) {
  const isOwner = user.role === 'admin' || user.role === 'owner';

  const [tls, setTls] = useState([]);
  const [agents, setAgents] = useState([]);

  const [importFile, setImportFile] = useState(null);
  const [importBatch, setImportBatch] = useState('');
  const [importTlId, setImportTlId] = useState('');
  const [autoAssignImport, setAutoAssignImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);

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
  const [savingCase, setSavingCase] = useState(false);

  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/api/agents')
      .then((res) => {
        setTls(res.tls || []);
        setAgents(res.agents || []);
      })
      .catch(() => {});
  }, []);

  async function handleImportSubmit(e) {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    setError('');
    setBanner('');
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      if (importBatch) fd.append('batch_name', importBatch);
      if (isOwner && importTlId) fd.append('assigned_tl_id', importTlId);
      fd.append('auto_assign_by_zone', String(autoAssignImport));
      const res = await apiRequest('/api/cases/import', { method: 'POST', body: fd });
      setImportResult(res);
      setBanner(`Upload successful: ${res.inserted} new Loan IDs added, ${res.updated} updated, ${res.skipped} skipped.`);
      setImportFile(null);
      setImportBatch('');
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }

  async function handleCreateCase(e) {
    e.preventDefault();
    setSavingCase(true);
    setError('');
    setBanner('');
    try {
      await apiRequest('/api/cases', { method: 'POST', body: newCase });
      setBanner(`Loan ID "${newCase.loan_account_no}" added successfully!`);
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
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingCase(false);
    }
  }

  return (
    <div>
      <div className="toolbar">
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          Bulk import Excel / CSV portfolios or add individual Loan IDs cleanly
        </div>
        <div className="toolbar-group">
          <button
            className="btn btn-outline"
            onClick={() => downloadWithAuth('/api/cases/template', 'loan_recovery_template.xlsx')}
          >
            <FileSpreadsheet size={15} /> Download Sample Excel Template
          </button>
          <button className="btn btn-outline" onClick={() => onNavigate('cases')}>
            View All Loan IDs →
          </button>
        </div>
      </div>

      {banner && <div className="success-box">{banner}</div>}
      {error && <div className="error-box">{error}</div>}

      <div className="grid-2">
        {/* Bulk Excel / CSV Upload Card */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Upload size={18} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: 16 }}>Bulk Upload Excel / CSV File</h3>
          </div>

          <form onSubmit={handleImportSubmit}>
            <div className="form-field" style={{ marginBottom: 12 }}>
              <label>Select Spreadsheet (.xlsx, .xls, .csv) *</label>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="input"
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                required
              />
            </div>

            <div className="form-field" style={{ marginBottom: 12 }}>
              <label>Batch / Portfolio Name (Optional)</label>
              <input
                className="input"
                value={importBatch}
                onChange={(e) => setImportBatch(e.target.value)}
                placeholder="e.g., HDFC Dec Bucket 2"
              />
            </div>

            {isOwner && (
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Assign Entire Batch to Team Leader (Optional)</label>
                <select className="select" value={importTlId} onChange={(e) => setImportTlId(e.target.value)}>
                  <option value="">Keep Unassigned / Use Agent Code Column</option>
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
              Auto-assign cases to Agents matching Area / Zone
            </label>

            <button type="submit" className="btn btn-primary" disabled={importing} style={{ width: '100%', justifyContent: 'center', padding: 10 }}>
              <Upload size={15} /> {importing ? 'Uploading & Segregating...' : 'Upload & Segregate Data'}
            </button>
          </form>

          {importResult && (
            <div style={{ marginTop: 16, padding: 12, background: 'var(--surface-muted)', borderRadius: 8, fontSize: 13 }}>
              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <CheckCircle2 size={16} color="var(--success)" /> Import Summary ({importResult.batch_name})
              </div>
              <div>Total Rows: <strong>{importResult.total_rows}</strong></div>
              <div style={{ color: 'var(--success)' }}>Inserted: <strong>{importResult.inserted}</strong></div>
              <div>Updated: <strong>{importResult.updated}</strong> · Skipped: <strong>{importResult.skipped}</strong></div>
              {importResult.errors?.length > 0 && (
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--danger)', fontSize: 12 }}>
                  {importResult.errors.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Manual Single Loan ID Entry Card */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <Plus size={18} color="var(--success)" />
            <h3 style={{ margin: 0, fontSize: 16 }}>Add Single Loan ID Manually</h3>
          </div>

          <form onSubmit={handleCreateCase}>
            <div className="form-grid">
              <div className="form-field">
                <label>Loan ID (LAN) *</label>
                <input className="input" required placeholder="e.g., LN-HDFC-9001" value={newCase.loan_account_no} onChange={(e) => setNewCase({ ...newCase, loan_account_no: e.target.value })} />
              </div>
              <div className="form-field">
                <label>Customer Name *</label>
                <input className="input" required placeholder="Borrower Name" value={newCase.borrower_name} onChange={(e) => setNewCase({ ...newCase, borrower_name: e.target.value })} />
              </div>
              <div className="form-field">
                <label>Mobile Number</label>
                <input className="input" placeholder="10-digit phone" value={newCase.phone} onChange={(e) => setNewCase({ ...newCase, phone: e.target.value })} />
              </div>
              <div className="form-field">
                <label>Bank / NBFC</label>
                <input className="input" placeholder="HDFC Bank / Bajaj" value={newCase.bank_nbfc} onChange={(e) => setNewCase({ ...newCase, bank_nbfc: e.target.value })} />
              </div>
              <div className="form-field">
                <label>Area / Zone</label>
                <input className="input" placeholder="e.g., South Zone" value={newCase.area_zone} onChange={(e) => setNewCase({ ...newCase, area_zone: e.target.value })} />
              </div>
              <div className="form-field">
                <label>City & Pincode</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input" placeholder="City" value={newCase.city} onChange={(e) => setNewCase({ ...newCase, city: e.target.value })} />
                  <input className="input" placeholder="Pin" value={newCase.pincode} onChange={(e) => setNewCase({ ...newCase, pincode: e.target.value })} />
                </div>
              </div>
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label>Full Address</label>
                <input className="input" placeholder="House / Street / Landmark" value={newCase.address} onChange={(e) => setNewCase({ ...newCase, address: e.target.value })} />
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
                  <label>Assign TL (Optional)</label>
                  <select className="select" value={newCase.assigned_tl_id} onChange={(e) => setNewCase({ ...newCase, assigned_tl_id: e.target.value })}>
                    <option value="">Unassigned</option>
                    {tls.filter((t) => t.is_active).map((t) => (
                      <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-field">
                <label>Assign Agent (Optional)</label>
                <select className="select" value={newCase.assigned_agent_id} onChange={(e) => setNewCase({ ...newCase, assigned_agent_id: e.target.value })}>
                  <option value="">Unassigned</option>
                  {agents.filter((a) => a.is_active).map((a) => (
                    <option key={a.id} value={a.id}>{a.full_name} ({a.agent_code})</option>
                  ))}
                </select>
              </div>
            </div>

            <button type="submit" className="btn btn-success" disabled={savingCase} style={{ marginTop: 14, width: '100%', justifyContent: 'center', padding: 10 }}>
              <Plus size={15} /> {savingCase ? 'Saving Loan ID...' : 'Save Loan ID'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
