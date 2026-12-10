import React, { useEffect, useState } from 'react';
import { UserPlus, KeyRound, Edit3, Trash2, X, ShieldCheck, ShieldOff } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../api';

export default function AgentsTab({ user }) {
  const [agents, setAgents] = useState([]);
  const [tls, setTls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const isOwner = user.role === 'admin' || user.role === 'owner';

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    role: 'agent',
    agent_code: '',
    username: '',
    password: '',
    full_name: '',
    phone: '',
    assigned_zone: '',
    tl_id: '',
    monthly_target: '',
  });

  const [editMember, setEditMember] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    phone: '',
    assigned_zone: '',
    tl_id: '',
    monthly_target: '',
    new_password: '',
  });

  async function loadTeam() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/agents');
      setAgents(res.agents || []);
      setTls(res.tls || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTeam();
  }, []);

  function openCreateModal(defaultRole) {
    setForm({
      role: defaultRole,
      agent_code: '',
      username: '',
      password: '',
      full_name: '',
      phone: '',
      assigned_zone: '',
      tl_id: '',
      monthly_target: '',
    });
    setShowCreate(true);
  }

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    setBanner('');
    try {
      const res = await apiRequest('/api/agents', { method: 'POST', body: form });
      const created = res.agent;
      setBanner(
        `${created.role === 'tl' ? 'Team Leader' : 'Agent'} ID created! Code: ${created.agent_code}, Username: ${created.username}`
      );
      setShowCreate(false);
      await loadTeam();
    } catch (err) {
      setError(err.message);
    }
  }

  function openEdit(member) {
    setEditMember(member);
    setEditForm({
      full_name: member.full_name,
      phone: member.phone || '',
      assigned_zone: member.assigned_zone || '',
      tl_id: member.tl_id ? String(member.tl_id) : '',
      monthly_target: member.monthly_target ? String(member.monthly_target) : '',
      new_password: '',
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (!editMember) return;
    setError('');
    setBanner('');
    try {
      await apiRequest(`/api/agents/${editMember.id}`, {
        method: 'PATCH',
        body: editForm,
      });
      setBanner(`Updated ${editForm.full_name}${editForm.new_password ? ' (password reset)' : ''}`);
      setEditMember(null);
      await loadTeam();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleActive(member) {
    try {
      await apiRequest(`/api/agents/${member.id}`, {
        method: 'PATCH',
        body: { is_active: !member.is_active },
      });
      await loadTeam();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteMember(member) {
    if (!isOwner) return;
    const roleLabel = member.role === 'tl' ? 'Team Leader (TL)' : 'Field Agent';
    const extraWarn = member.role === 'agent'
      ? ' Any visit logs by this agent will also be removed (loan cases stay unassigned).'
      : ' Agents and cases under this TL will become unassigned.';
    if (!window.confirm(`Permanently delete ${roleLabel} "${member.full_name}" (${member.agent_code})?${extraWarn}`)) {
      return;
    }
    setError('');
    setBanner('');
    try {
      const res = await apiRequest(`/api/agents/${member.id}`, { method: 'DELETE' });
      setBanner(res.message);
      await loadTeam();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="toolbar">
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {isOwner
            ? 'Create, edit, disable, or delete Team Leader (TL) IDs and Field Agent IDs'
            : `Create & manage Field Agent IDs under your Team (${user.agent_code})`}
        </div>
        <div className="toolbar-group">
          {isOwner && (
            <button className="btn btn-outline" onClick={() => openCreateModal('tl')}>
              <UserPlus size={15} /> Create TL ID
            </button>
          )}
          <button className="btn btn-primary" onClick={() => openCreateModal('agent')}>
            <UserPlus size={15} /> Create Agent ID
          </button>
        </div>
      </div>

      {banner && <div className="success-box">{banner}</div>}
      {error && <div className="error-box">{error}</div>}

      {/* Team Leaders Section (Owner Only) */}
      {isOwner && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="toolbar" style={{ marginBottom: 10 }}>
            <strong>Team Leaders (TLs) — {tls.length}</strong>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              TLs sign in to this Web Portal to manage their own team & cases
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>TL ID</th>
                  <th>TL Name</th>
                  <th>Username</th>
                  <th>Zone</th>
                  <th>Team Size & Cases</th>
                  <th>Target / Collected</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8}>Loading Team Leaders...</td></tr>
                ) : tls.length === 0 ? (
                  <tr><td colSpan={8} style={{ color: 'var(--text-muted)' }}>No Team Leaders yet. Click "Create TL ID" above.</td></tr>
                ) : tls.map((t) => (
                  <tr key={t.id}>
                    <td><code style={{ fontWeight: 700, color: '#92400e' }}>{t.agent_code}</code></td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{t.full_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.phone || 'No phone'}</div>
                    </td>
                    <td><code>{t.username}</code></td>
                    <td><span className="badge badge-amber">{t.assigned_zone || 'All Zones'}</span></td>
                    <td>
                      <div><strong>{t.team_agents_count}</strong> agents</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.team_cases_count} team cases</div>
                    </td>
                    <td>
                      <div>Target: {formatCurrency(t.monthly_target)}</div>
                      <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 700 }}>
                        Collected: {formatCurrency(t.team_collected_amount)}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${t.is_active ? 'badge-green' : 'badge-red'}`}>
                        {t.is_active ? 'Active TL' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => openEdit(t)}>
                          <Edit3 size={13} /> Edit
                        </button>
                        <button
                          className={`btn btn-sm ${t.is_active ? 'btn-outline' : 'btn-success'}`}
                          onClick={() => toggleActive(t)}
                        >
                          {t.is_active ? <><ShieldOff size={13} /> Disable</> : <><ShieldCheck size={13} /> Enable</>}
                        </button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDeleteMember(t)} title="Delete TL ID">
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Field Agents Section */}
      <div className="card">
        <div className="toolbar" style={{ marginBottom: 10 }}>
          <strong>{isOwner ? `All Field Agents — ${agents.length}` : `My Team Agents — ${agents.length}`}</strong>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Agents sign in on the Android APK Mobile App
          </span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Agent ID</th>
                <th>Agent Name</th>
                <th>Username</th>
                {isOwner && <th>TL Name</th>}
                <th>Assigned Zone</th>
                <th>Cases & Overdue</th>
                <th>Visits / Collected</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={isOwner ? 9 : 8}>Loading agents...</td></tr>
              ) : agents.length === 0 ? (
                <tr><td colSpan={isOwner ? 9 : 8} style={{ color: 'var(--text-muted)' }}>No agents created yet. Click "Create Agent ID" to add your field team.</td></tr>
              ) : agents.map((a) => (
                <tr key={a.id}>
                  <td><code style={{ fontWeight: 700, color: 'var(--primary)' }}>{a.agent_code}</code></td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{a.full_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.phone || 'No phone'}</div>
                  </td>
                  <td><code>{a.username}</code></td>
                  {isOwner && (
                    <td>
                      {a.tl_name ? (
                        <span className="badge badge-amber">{a.tl_name} ({a.tl_code})</span>
                      ) : (
                        <span className="badge badge-gray">Direct (Owner)</span>
                      )}
                    </td>
                  )}
                  <td><span className="badge badge-blue">{a.assigned_zone || 'All Zones'}</span></td>
                  <td>
                    <div><strong>{a.assigned_cases_count}</strong> cases</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{formatCurrency(a.assigned_overdue_total)}</div>
                  </td>
                  <td>
                    <div><strong>{a.visits_today_count}</strong> today ({a.total_visits_count} total)</div>
                    <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>
                      {formatCurrency(a.total_collected_amount)} / {formatCurrency(a.monthly_target)}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${a.is_active ? (a.is_on_duty ? 'badge-green' : 'badge-amber') : 'badge-red'}`}>
                      {!a.is_active ? 'Disabled' : a.is_on_duty ? 'On Duty' : 'Off Duty'}
                    </span>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      {a.last_ping_at ? formatDateTime(a.last_ping_at) : 'Never logged in'}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-outline btn-sm" onClick={() => openEdit(a)} title="Edit / Reset Password">
                        <Edit3 size={13} /> Edit
                      </button>
                      <button
                        className={`btn btn-sm ${a.is_active ? 'btn-outline' : 'btn-success'}`}
                        onClick={() => toggleActive(a)}
                      >
                        {a.is_active ? <><ShieldOff size={13} /> Disable</> : <><ShieldCheck size={13} /> Enable</>}
                      </button>
                      {isOwner && (
                        <button className="btn btn-danger btn-sm" onClick={() => handleDeleteMember(a)} title="Delete Agent ID">
                          <Trash2 size={13} /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create TL / Agent Modal */}
      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>
                {form.role === 'tl' ? 'Create Team Leader (TL) ID' : 'Create Field Agent ID'}
              </h3>
              <button className="btn btn-outline btn-sm" onClick={() => setShowCreate(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="form-grid">
                <div className="form-field">
                  <label>{form.role === 'tl' ? 'TL ID Code *' : 'Agent ID Code *'}</label>
                  <input
                    className="input"
                    required
                    placeholder={form.role === 'tl' ? 'e.g., TL003' : 'e.g., AG004'}
                    value={form.agent_code}
                    onChange={(e) => setForm({ ...form, agent_code: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label>Full Name *</label>
                  <input className="input" required placeholder="Full Name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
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
                <div className="form-field">
                  <label>Monthly Recovery Target (₹)</label>
                  <input type="number" className="input" placeholder="e.g., 250000" value={form.monthly_target} onChange={(e) => setForm({ ...form, monthly_target: e.target.value })} />
                </div>
                {isOwner && form.role === 'agent' && (
                  <div className="form-field">
                    <label>Assign Under Team Leader (TL)</label>
                    <select className="select" value={form.tl_id} onChange={(e) => setForm({ ...form, tl_id: e.target.value })}>
                      <option value="">Direct (No TL)</option>
                      {tls.filter((t) => t.is_active).map((t) => (
                        <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowCreate(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">
                  {form.role === 'tl' ? 'Create TL ID' : 'Create Agent ID'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit / Reset Password Modal */}
      {editMember && (
        <div className="modal-backdrop" onClick={() => setEditMember(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="toolbar">
              <h3 style={{ margin: 0 }}>Edit {editMember.role === 'tl' ? 'TL' : 'Agent'}: {editMember.agent_code}</h3>
              <button className="btn btn-outline btn-sm" onClick={() => setEditMember(null)}><X size={15} /></button>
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
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Monthly Recovery Target (₹)</label>
                <input type="number" className="input" value={editForm.monthly_target} onChange={(e) => setEditForm({ ...editForm, monthly_target: e.target.value })} />
              </div>
              {isOwner && editMember.role === 'agent' && (
                <div className="form-field" style={{ marginBottom: 12 }}>
                  <label>Team Leader (TL)</label>
                  <select className="select" value={editForm.tl_id} onChange={(e) => setEditForm({ ...editForm, tl_id: e.target.value })}>
                    <option value="">Direct (No TL)</option>
                    {tls.map((t) => (
                      <option key={t.id} value={t.id}>{t.full_name} ({t.agent_code})</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-field" style={{ marginBottom: 16 }}>
                <label><KeyRound size={12} /> Reset Password (leave blank to keep unchanged)</label>
                <input className="input" type="password" minLength={6} placeholder="New password (optional)" value={editForm.new_password} onChange={(e) => setEditForm({ ...editForm, new_password: e.target.value })} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-outline" onClick={() => setEditMember(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
