import React, { useEffect, useState } from 'react';
import { Sparkles, MapPin, Camera, RefreshCw } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../api';

export default function DashboardTab({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function loadSummary() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/dashboard/summary');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSummary();
  }, []);

  async function handleDemoSeed() {
    setSeeding(true);
    setMessage('');
    setError('');
    try {
      const res = await apiRequest('/api/dashboard/demo-seed', { method: 'POST' });
      setMessage(res.message);
      await loadSummary();
    } catch (err) {
      setError(err.message);
    } finally {
      setSeeding(false);
    }
  }

  if (loading && !data) return <div className="card">Loading dashboard...</div>;
  if (error) return <div className="error-box">{error}</div>;

  const { kpis, byBank, byBucket, ptpQueue, recentVisits } = data;

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-group">
          <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            Real-time portfolio segregation, collection & field operations overview
          </span>
        </div>
        <div className="toolbar-group">
          {kpis.total_cases === 0 && (
            <button className="btn btn-success" onClick={handleDemoSeed} disabled={seeding}>
              <Sparkles size={15} />
              {seeding ? 'Loading Demo...' : 'Load Sample Demo Data'}
            </button>
          )}
          <button className="btn btn-outline" onClick={loadSummary}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </div>

      {message && <div className="success-box">{message}</div>}

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">Total Loan Cases</div>
          <div className="kpi-value">{kpis.total_cases}</div>
          <div className="kpi-sub">{kpis.unassigned_cases} unassigned cases</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Overdue Pool</div>
          <div className="kpi-value">{formatCurrency(kpis.total_overdue)}</div>
          <div className="kpi-sub">POS: {formatCurrency(kpis.total_outstanding)}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Collected</div>
          <div className="kpi-value" style={{ color: 'var(--success)' }}>{formatCurrency(kpis.total_collected)}</div>
          <div className="kpi-sub">Today: {formatCurrency(kpis.collected_today)}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Field Agents & Visits</div>
          <div className="kpi-value">{kpis.on_duty_agents} / {kpis.active_agents}</div>
          <div className="kpi-sub">{kpis.visits_today} visits logged today</div>
        </div>
        <div className="card">
          <div className="kpi-label">PTP Alerts</div>
          <div className="kpi-value" style={{ color: kpis.ptp_overdue > 0 ? 'var(--danger)' : 'var(--warning)' }}>
            {kpis.ptp_due_today} Today
          </div>
          <div className="kpi-sub">{kpis.ptp_overdue} overdue PTPs</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="toolbar" style={{ marginBottom: 10 }}>
            <strong>Segregation by Bank / NBFC</strong>
            <button className="btn btn-outline btn-sm" onClick={() => onNavigate('cases')}>View All Cases</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Bank / Portfolio</th>
                  <th>Cases</th>
                  <th>Overdue</th>
                  <th>Collected</th>
                </tr>
              </thead>
              <tbody>
                {byBank.length === 0 ? (
                  <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>No cases uploaded yet.</td></tr>
                ) : byBank.map((b) => (
                  <tr key={b.label}>
                    <td><strong>{b.label}</strong></td>
                    <td>{b.count}</td>
                    <td>{formatCurrency(b.overdue)}</td>
                    <td style={{ color: 'var(--success)', fontWeight: 600 }}>{formatCurrency(b.collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="toolbar" style={{ marginBottom: 10 }}>
            <strong>Segregation by DPD Bucket</strong>
            <button className="btn btn-outline btn-sm" onClick={() => onNavigate('cases')}>Assign Agents</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Bucket (DPD)</th>
                  <th>Cases</th>
                  <th>Overdue</th>
                  <th>Collected</th>
                </tr>
              </thead>
              <tbody>
                {byBucket.length === 0 ? (
                  <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>No bucket data yet.</td></tr>
                ) : byBucket.map((b) => (
                  <tr key={b.label}>
                    <td><span className="badge badge-blue">{b.label}</span></td>
                    <td>{b.count}</td>
                    <td>{formatCurrency(b.overdue)}</td>
                    <td style={{ color: 'var(--success)', fontWeight: 600 }}>{formatCurrency(b.collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="toolbar" style={{ marginBottom: 10 }}>
            <strong>PTP & Follow-Up Queue</strong>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Borrower</th>
                  <th>PTP Date</th>
                  <th>Amount</th>
                  <th>Agent</th>
                </tr>
              </thead>
              <tbody>
                {ptpQueue.length === 0 ? (
                  <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>No pending PTPs.</td></tr>
                ) : ptpQueue.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.borrower_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.loan_account_no}</div>
                    </td>
                    <td><span className="badge badge-amber">{p.ptp_date}</span></td>
                    <td>{formatCurrency(p.ptp_amount || p.overdue_amount)}</td>
                    <td>{p.agent_name || 'Unassigned'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="toolbar" style={{ marginBottom: 10 }}>
            <strong>Recent Field Visits (Photo & GPS)</strong>
            <button className="btn btn-outline btn-sm" onClick={() => onNavigate('visits')}>All Visits</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Photo</th>
                  <th>Borrower / Agent</th>
                  <th>Status</th>
                  <th>GPS / Time</th>
                </tr>
              </thead>
              <tbody>
                {recentVisits.length === 0 ? (
                  <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>No field visits logged yet.</td></tr>
                ) : recentVisits.map((v) => (
                  <tr key={v.id}>
                    <td>
                      {v.photo_path ? (
                        <img src={v.photo_path} alt="Visit" className="visit-thumb" />
                      ) : (
                        <span className="badge badge-gray"><Camera size={12} /> No Photo</span>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{v.borrower_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>By {v.agent_name} ({v.agent_code})</div>
                    </td>
                    <td>
                      <span className="badge badge-blue">{v.visit_status}</span>
                      {v.collected_amount > 0 && (
                        <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>+{formatCurrency(v.collected_amount)}</div>
                      )}
                    </td>
                    <td style={{ fontSize: 11 }}>
                      <div>{formatDateTime(v.visited_at)}</div>
                      {v.latitude && v.longitude && (
                        <a
                          href={`https://maps.google.com/?q=${v.latitude},${v.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          <MapPin size={11} /> Map
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
