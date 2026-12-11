import React, { useEffect, useState } from 'react';
import { MapPin, Camera, RefreshCw, X, ShieldCheck, AlertTriangle } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../api';

export default function VisitsTab({ user }) {
  const [visits, setVisits] = useState([]);
  const [agents, setAgents] = useState([]);
  const [tls, setTls] = useState([]);
  const [filters, setFilters] = useState({ tl_id: '', agent_id: '', visit_status: '', date_from: '', date_to: '', has_photo: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedVisit, setSelectedVisit] = useState(null);

  const isOwner = user.role === 'admin' || user.role === 'owner';

  async function loadVisits() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const [visitsRes, agentsRes] = await Promise.all([
        apiRequest(`/api/visits?${qs.toString()}`),
        apiRequest('/api/agents'),
      ]);
      setVisits(visitsRes.visits);
      setAgents(agentsRes.agents || []);
      setTls(agentsRes.tls || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadVisits();
  }, [filters]);

  function renderVerificationBadge(v) {
    const isCamera = v.capture_source !== 'gallery';
    const dist = v.distance_from_case_m;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 4 }}>
        <span className={`badge ${isCamera ? 'badge-green' : 'badge-amber'}`}>
          {isCamera ? <><ShieldCheck size={11} /> Live Camera</> : <><AlertTriangle size={11} /> Gallery</>}
        </span>
        {dist != null && (
          <span className={`badge ${dist <= 500 ? 'badge-green' : 'badge-red'}`}>
            {dist <= 500 ? `On-Site (${dist}m)` : `Off-Site (${(dist / 1000).toFixed(1)} km)`}
          </span>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          {isOwner && (
            <select className="select" value={filters.tl_id} onChange={(e) => setFilters({ ...filters, tl_id: e.target.value })}>
              <option value="">All Team Leaders</option>
              {tls.map((t) => <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>)}
            </select>
          )}
          <select className="select" value={filters.agent_id} onChange={(e) => setFilters({ ...filters, agent_id: e.target.value })}>
            <option value="">All Agents</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.full_name} ({a.agent_code})</option>)}
          </select>
          <select className="select" value={filters.visit_status} onChange={(e) => setFilters({ ...filters, visit_status: e.target.value })}>
            <option value="">All Dispositions</option>
            <option value="PTP">PTP</option>
            <option value="Collected">Collected</option>
            <option value="Door Locked">Door Locked</option>
            <option value="Shifted">Shifted</option>
            <option value="Not Traceable">Not Traceable</option>
            <option value="Refused">Refused</option>
            <option value="Visited">Visited</option>
          </select>
          <input type="date" className="input" value={filters.date_from} onChange={(e) => setFilters({ ...filters, date_from: e.target.value })} title="From Date" />
          <input type="date" className="input" value={filters.date_to} onChange={(e) => setFilters({ ...filters, date_to: e.target.value })} title="To Date" />
          <select className="select" value={filters.has_photo} onChange={(e) => setFilters({ ...filters, has_photo: e.target.value })}>
            <option value="">All Visits</option>
            <option value="true">With Photo Only</option>
          </select>
          <button className="btn btn-outline" onClick={loadVisits}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Watermarked Photo</th>
                <th>Timestamp & Verification</th>
                <th>Agent</th>
                <th>Borrower & Loan ID</th>
                <th>Disposition & Receipt</th>
                <th>GPS Location</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7}>Loading field visits...</td></tr>
              ) : visits.length === 0 ? (
                <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No field visits found.</td></tr>
              ) : visits.map((v) => (
                <tr key={v.id}>
                  <td>
                    {v.photo_path ? (
                      <img
                        src={v.photo_path}
                        alt="Visit"
                        className="visit-thumb"
                        onClick={() => setSelectedVisit(v)}
                      />
                    ) : (
                      <span className="badge badge-gray"><Camera size={12} /> No Photo</span>
                    )}
                  </td>
                  <td style={{ fontSize: 12 }}>
                    <div>{formatDateTime(v.visited_at)}</div>
                    {renderVerificationBadge(v)}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{v.agent_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{v.agent_code}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{v.borrower_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{v.loan_account_no} · {v.bank_nbfc}</div>
                  </td>
                  <td>
                    <span className="badge badge-blue">{v.visit_status}</span>
                    {v.collected_amount > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--success)', fontWeight: 700, marginTop: 2 }}>
                        +{formatCurrency(v.collected_amount)} ({v.payment_mode || 'Cash'})
                      </div>
                    )}
                    {v.receipt_no && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Receipt: <code>{v.receipt_no}</code></div>
                    )}
                    {v.ptp_date && (
                      <div style={{ fontSize: 11, color: 'var(--warning)' }}>PTP: {v.ptp_date}</div>
                    )}
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {v.latitude && v.longitude ? (
                      <a
                        href={`https://maps.google.com/?q=${v.latitude},${v.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <MapPin size={13} /> {v.latitude.toFixed(5)}, {v.longitude.toFixed(5)}
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>No GPS</span>
                    )}
                  </td>
                  <td style={{ maxWidth: 220, fontSize: 12 }}>{v.remarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedVisit && (
        <div className="modal-backdrop" onClick={() => setSelectedVisit(null)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <div>
                <h3 style={{ margin: 0 }}>Visit Proof Verification</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {selectedVisit.borrower_name} ({selectedVisit.loan_account_no}) · Visited by {selectedVisit.agent_name}
                </div>
              </div>
              <button className="btn btn-outline btn-sm" onClick={() => setSelectedVisit(null)}><X size={15} /></button>
            </div>

            {selectedVisit.photo_path && (
              <img
                src={selectedVisit.photo_path}
                alt="Visit Verification"
                style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 8, background: '#0f172a', marginBottom: 14 }}
              />
            )}

            <div className="form-grid" style={{ fontSize: 13 }}>
              <div><strong>Visited At:</strong> {formatDateTime(selectedVisit.visited_at)}</div>
              <div><strong>Status:</strong> {selectedVisit.visit_status}</div>
              <div><strong>Capture Source:</strong> {selectedVisit.capture_source === 'gallery' ? 'Gallery Upload' : 'Live Camera (Verified)'}</div>
              <div>
                <strong>Site Check:</strong>{' '}
                {selectedVisit.distance_from_case_m != null
                  ? `${selectedVisit.distance_from_case_m}m from pinned location`
                  : 'First pinned visit'}
              </div>
              <div><strong>Collected:</strong> {formatCurrency(selectedVisit.collected_amount)} {selectedVisit.receipt_no ? `(${selectedVisit.receipt_no})` : ''}</div>
              <div><strong>PTP:</strong> {selectedVisit.ptp_date || '—'}</div>
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>GPS Coordinates:</strong>{' '}
                {selectedVisit.latitude && selectedVisit.longitude ? (
                  <a href={`https://maps.google.com/?q=${selectedVisit.latitude},${selectedVisit.longitude}`} target="_blank" rel="noreferrer">
                    {selectedVisit.latitude}, {selectedVisit.longitude} (Open Google Maps)
                  </a>
                ) : 'Not captured'}
              </div>
              <div style={{ gridColumn: '1 / -1' }}><strong>Remarks:</strong> {selectedVisit.remarks || '—'}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
