import React, { useEffect, useState } from 'react';
import { UserPlus, KeyRound, Edit3, X, ShieldCheck, ShieldOff } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../api';

export default function AgentsTab() {
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    agent_code: '',
    username: '',
    password: '',
    full_name: '',
    phone: '',
    assigned_zone: '',
  });

  const [editAgent, setEditAgent] = useState(null);
  const [editForm, setEditForm] = useState({ full_name: '', phone: '', assigned_zone: '', new_password: '' });

  async function loadAgents() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/agents');
      setAgents(res.agents);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAgents();
  }, []);

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    setBanner('');
    try {
      const res = await apiRequest('/api/agents', { method: 'POST', body: form });
      setBanner(`Agent ID created! Code: ${res.agent.agent_code}, Username: ${res.agent.username}`);
      setShowCreate(false);
      setForm({ agent_code: '', username: '', password: '', full_name: '', phone: '', assigned_zone: '' });
      await loadAgents();
    } catch (err) {
      setError(err.message);
    }
  }

  function openEdit(agent) {
    setEditAgent(agent);
    setEditForm({
      full_name: agent.full_name,
      phone: agent.phone || '',
      assigned_zone: agent.assigned_zone || '',
      new_password: '',
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (!editAgent) return;
    setError('');
    setBanner('');
    try {
      await apiRequest(`/api/agents/${editAgent.id}`, {
        method: 'PATCH',
        body: editForm,
      });
      setBanner(`Updated ${editForm.full_name}${editForm.new_password ? ' (password reset)' : ''}`);
      setEditAgent(null);
      await loadAgents();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleActive(agent) {
    try {
      await apiRequest(`/api/agents/${agent.id}`, {
        method: 'PATCH',
        body: { is_active: !agent.is_active },
      });
      await loadAgents();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="toolbar">
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          Create & manage Agent IDs, Login Passwords, Assigned Zones, and Access Control
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          <UserPlus size={15} /> Create New Agent ID
        </button>
      </div>

      {banner && <div className="success-box">{banner}</div>}
      {error && <div className="error-box">{error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Agent ID & Name</th>
                <th>Login Username</th>
                <th>Assigned Zone</th>
                <th>Cases & Overdue</th>
                <th>Visits Today / Collected</th>
                <th>Status & Last Ping</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7}>Loading agents...</td></tr>
              ) : agents.length === 0 ? (
                <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No agents created yet. Click "Create New Agent ID" to add your field team.</td></tr>
              ) : agents.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{a.full_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.agent_code} · {a.phone || 'No phone'}</div>
                  </td>
                  <td><code>{a.username}</code></td>
                  <td><span className="badge badge-blue">{a.assigned_zone || 'All Zones'}</span></td>
                  <td>
                    <div><strong>{a.assigned_cases_count}</strong> cases</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{formatCurrency(a.assigned_overdue_total)}</div>
                  </td>
                  <td>
                    <div><strong>{a.visits_today_count}</strong> today ({a.total_visits_count} total)</div>
                    <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>{formatCurrency(a.total_collected_amount)}</div>
                  </td>
                  <td>
                    <span className={`badge ${a.is_active ? (a.is_on_duty ? 'badge-green' : 'badge-amber') : 'badge-red'}`}>
                      {!a.is_active ? 'Disabled' : a.is_on_duty ? 'Active · On Duty' : 'Active · Off Duty'}
                    </span>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      {a.last_ping_at ? formatDateTime(a.last_ping_at) : 'Never logged in'}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-outline btn-sm" onClick={() => openEdit(a)} title="Edit / Reset Password">
                        <Edit3 size={13} /> Edit / Key
                      </button>
                      <button
                        className={`btn btn-sm ${a.is_active ? 'btn-danger' : 'btn-success'}`}
                        onClick={() => toggleActive(a)}
                      >
                        {a.is_active ? <><ShieldOff size={13} /> Disable</> : <><ShieldCheck size={13} /> Enable</>}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Agent Modal */}
      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>Create Field Agent ID</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setShowCreate(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="form-grid">
                <div className="form-field">
                  <label>Agent Code *</label>
                  <input className="input" required placeholder="e.g., AG004" value={form.agent_code} onChange={(e) => setForm({ ...form, agent_code: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Full Name *</label>
                  <input className="input" required placeholder="Agent Name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Login Username *</label>
                  <input className="input" required placeholder="e.g., amit.kumar" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Password (min 6 chars) *</label>
                  <input className="input" type="password" required minLength={6} placeholder="Set initial password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Phone Number</label>
                  <input className="input" placeholder="10-digit mobile" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Assigned Area / Zone</label>
                  <input className="input" placeholder="e.g., South Zone, 122001" value={form.assigned_zone} onChange={(e) => setForm({ ...form, assigned_zone: e.target.value })} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowCreate(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Agent ID</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Reset Password Modal */}
      {editAgent && (
        <div className="modal-backdrop" onClick={() => setEditAgent(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>Edit Agent: {editAgent.agent_code}</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setEditAgent(null)}><X size={15} /></button>
            </div>
            <form onSubmit={handleUpdate}>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Full Name</label>
                <input className="input" required value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} />
              </div>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Phone</label>
                <input className="input" value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} />
              </div>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Assigned Area / Zone (comma-separated for auto-assign)</label>
                <input className="input" value={editForm.assigned_zone} onChange={(e) => setEditForm({ ...editForm, assigned_zone: e.target.value })} />
              </div>
              <div className="form-field" style={{ marginBottom: 16 }}>
                <label><KeyRound size={12} /> Reset Password (leave blank to keep unchanged)</label>
                <input className="input" type="password" minLength={6} placeholder="New password (optional)" value={editForm.new_password} onChange={(e) => setEditForm({ ...editForm, new_password: e.target.value })} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-outline" onClick={() => setEditAgent(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
