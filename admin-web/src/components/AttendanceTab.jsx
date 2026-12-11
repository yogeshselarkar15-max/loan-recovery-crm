import React, { useEffect, useState } from 'react';
import { RefreshCw, MapPin, Camera, X, Navigation } from 'lucide-react';
import { apiRequest, formatDateTime } from '../api';

export default function AttendanceTab({ user }) {
  const isOwner = user.role === 'admin' || user.role === 'owner';

  const [records, setRecords] = useState([]);
  const [agents, setAgents] = useState([]);
  const [tls, setTls] = useState([]);
  const [filters, setFilters] = useState({ date: '', tl_id: '', agent_id: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lightboxImg, setLightboxImg] = useState('');

  async function loadAttendance() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const [attRes, agRes] = await Promise.all([
        apiRequest(`/api/attendance?${qs.toString()}`),
        apiRequest('/api/agents'),
      ]);
      setRecords(attRes.attendance || []);
      setAgents(agRes.agents || []);
      setTls(agRes.tls || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAttendance();
  }, [filters]);

  return (
    <div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <input
            type="date"
            className="input"
            value={filters.date}
            onChange={(e) => setFilters({ ...filters, date: e.target.value })}
            title="Filter by Date"
          />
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
          <button className="btn btn-outline" onClick={() => setFilters({ date: '', tl_id: '', agent_id: '' })}>
            All Dates
          </button>
          <button className="btn btn-outline" onClick={loadAttendance}>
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
                <th>Date</th>
                <th>Agent ID & Name</th>
                {isOwner && <th>TL Name</th>}
                <th>Punch-In Selfie & GPS</th>
                <th>Punch-Out & Time</th>
                <th>Visits</th>
                <th>Distance (KM)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={isOwner ? 8 : 7}>Loading attendance logs...</td></tr>
              ) : records.length === 0 ? (
                <tr><td colSpan={isOwner ? 8 : 7} style={{ color: 'var(--text-muted)' }}>No attendance punch-ins recorded yet.</td></tr>
              ) : records.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.work_date}</strong></td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{r.agent_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.agent_code} · {r.phone || '—'}</div>
                  </td>
                  {isOwner && (
                    <td>
                      {r.tl_name ? (
                        <span className="badge badge-amber">{r.tl_name} ({r.tl_code})</span>
                      ) : (
                        <span className="badge badge-gray">Direct</span>
                      )}
                    </td>
                  )}
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {r.punch_in_photo ? (
                        <img
                          src={r.punch_in_photo}
                          alt="Punch-In Selfie"
                          className="visit-thumb"
                          onClick={() => setLightboxImg(r.punch_in_photo)}
                        />
                      ) : (
                        <span className="badge badge-gray"><Camera size={12} /> None</span>
                      )}
                      <div style={{ fontSize: 11 }}>
                        <div>{formatDateTime(r.punch_in_at)}</div>
                        {r.punch_in_lat && r.punch_in_lng && (
                          <a
                            href={`https://maps.google.com/?q=${r.punch_in_lat},${r.punch_in_lng}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          >
                            <MapPin size={11} /> Punch-In Map
                          </a>
                        )}
                      </div>
                    </div>
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {r.punch_out_at ? (
                      <div>
                        <div>{formatDateTime(r.punch_out_at)}</div>
                        {r.punch_out_lat && r.punch_out_lng && (
                          <a
                            href={`https://maps.google.com/?q=${r.punch_out_lat},${r.punch_out_lng}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--primary)', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          >
                            <MapPin size={11} /> Out Map
                          </a>
                        )}
                      </div>
                    ) : (
                      <span className="badge badge-green">Active Now</span>
                    )}
                  </td>
                  <td><span className="badge badge-blue">{r.visits_count || 0}</span></td>
                  <td>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Navigation size={13} color="var(--primary)" /> {r.distance_km || 0} km
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.gps_pings_count || 0} GPS pings</div>
                  </td>
                  <td>
                    <span className={`badge ${r.status === 'Completed' ? 'badge-blue' : 'badge-green'}`}>
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {lightboxImg && (
        <div className="modal-backdrop" onClick={() => setLightboxImg('')}>
          <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            <button
              className="btn btn-outline btn-sm"
              style={{ position: 'absolute', top: 10, right: 10, background: '#fff' }}
              onClick={() => setLightboxImg('')}
            >
              <X size={15} />
            </button>
            <img src={lightboxImg} alt="Attendance Selfie" style={{ maxWidth: '90vw', maxHeight: '88vh', borderRadius: 10 }} />
          </div>
        </div>
      )}
    </div>
  );
}
