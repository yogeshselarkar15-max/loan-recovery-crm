import React, { useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  KeyRound,
  Edit3,
  Trash2,
  X,
  ShieldCheck,
  ShieldOff,
  Phone,
  MapPin,
  Search,
  LayoutGrid,
  Table as TableIcon,
  Users,
  Briefcase,
  Camera,
  CalendarCheck,
  ChevronRight,
  Award,
  UserCheck,
} from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../api';

function formatShortDate(val) {
  if (!val) return '—';
  const normalized = String(val).includes('T') ? String(val) : String(val).replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
}

function getInitials(name) {
  const parts = String(name || 'U').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getTargetPercent(collected, target) {
  const t = Number(target) || 0;
  if (t <= 0) return 0;
  return Math.min(100, Math.round(((Number(collected) || 0) / t) * 100));
}

export default function AgentsTab({ user }) {
  const [agents, setAgents] = useState([]);
  const [tls, setTls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all'); // all | tl | agent | onduty | disabled
  const [viewMode, setViewMode] = useState('cards'); // cards | table

  const isOwner = user.role === 'admin' || user.role === 'owner';

  // HRMS 360 Profile State
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileData, setProfileData] = useState(null);
  const [profileTab, setProfileTab] = useState('overview'); // overview | cases | attendance | visits
  const [lightboxImg, setLightboxImg] = useState('');

  // Create & Edit modals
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

  async function openHrmsProfile(memberId) {
    setProfileOpen(true);
    setProfileLoading(true);
    setProfileTab('overview');
    try {
      const res = await apiRequest(`/api/agents/${memberId}/profile`);
      setProfileData(res);
    } catch (err) {
      setError(err.message);
      setProfileOpen(false);
    } finally {
      setProfileLoading(false);
    }
  }

  const hrmsSummary = useMemo(() => {
    const totalStaff = tls.length + agents.length;
    const onDutyCount = agents.filter((a) => a.is_active && a.is_on_duty).length;
    const presentToday = agents.filter((a) => Boolean(a.today_punch_in)).length;
    const totalCollected = agents.reduce((s, a) => s + Number(a.total_collected_amount || 0), 0);
    const totalTarget = agents.reduce((s, a) => s + Number(a.monthly_target || 0), 0);
    return {
      totalStaff,
      onDutyCount,
      presentToday,
      totalCollected,
      totalTarget,
      targetPct: getTargetPercent(totalCollected, totalTarget),
    };
  }, [agents, tls]);

  const matchesSearch = (m) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      String(m.full_name || '').toLowerCase().includes(q) ||
      String(m.agent_code || '').toLowerCase().includes(q) ||
      String(m.username || '').toLowerCase().includes(q) ||
      String(m.phone || '').toLowerCase().includes(q) ||
      String(m.assigned_zone || '').toLowerCase().includes(q) ||
      String(m.tl_name || '').toLowerCase().includes(q)
    );
  };

  const filteredTls = useMemo(() => {
    if (!isOwner) return [];
    if (roleFilter === 'agent' || roleFilter === 'onduty') return [];
    return tls.filter((t) => {
      if (roleFilter === 'disabled' && t.is_active) return false;
      return matchesSearch(t);
    });
  }, [tls, isOwner, roleFilter, search]);

  const filteredAgents = useMemo(() => {
    if (roleFilter === 'tl') return [];
    return agents.filter((a) => {
      if (roleFilter === 'onduty' && (!a.is_active || (!a.is_on_duty && !a.today_punch_in))) return false;
      if (roleFilter === 'disabled' && a.is_active) return false;
      return matchesSearch(a);
    });
  }, [agents, roleFilter, search]);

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

  function openEdit(member, e) {
    if (e) e.stopPropagation();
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
      const editedId = editMember.id;
      setEditMember(null);
      await loadTeam();
      if (profileOpen && profileData?.member?.id === editedId) {
        openHrmsProfile(editedId);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleActive(member, e) {
    if (e) e.stopPropagation();
    try {
      await apiRequest(`/api/agents/${member.id}`, {
        method: 'PATCH',
        body: { is_active: !member.is_active },
      });
      await loadTeam();
      if (profileOpen && profileData?.member?.id === member.id) {
        openHrmsProfile(member.id);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteMember(member, e) {
    if (e) e.stopPropagation();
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
      if (profileOpen && profileData?.member?.id === member.id) {
        setProfileOpen(false);
        setProfileData(null);
      }
      await loadTeam();
    } catch (err) {
      setError(err.message);
    }
  }

  const pMember = profileData?.member;
  const pStats = profileData?.stats || {};

  return (
    <div>
      {/* HRMS Summary KPI Strip */}
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="kpi-label">Total People Directory</div>
          <div className="kpi-value">{hrmsSummary.totalStaff}</div>
          <div className="kpi-sub">{tls.length} Team Leaders · {agents.length} Field Agents</div>
        </div>
        <div className="card">
          <div className="kpi-label">Present / On Duty Today</div>
          <div className="kpi-value" style={{ color: 'var(--success)' }}>
            {hrmsSummary.presentToday} <span style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 500 }}>/ {agents.length}</span>
          </div>
          <div className="kpi-sub">{hrmsSummary.onDutyCount} live GPS active right now</div>
        </div>
        <div className="card">
          <div className="kpi-label">Team Target Achievement</div>
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>{hrmsSummary.targetPct}%</div>
          <div className="hrms-progress-track">
            <div className="hrms-progress-fill" style={{ width: `${hrmsSummary.targetPct}%`, background: 'var(--primary)' }} />
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Field Collection</div>
          <div className="kpi-value" style={{ color: 'var(--success)' }}>{formatCurrency(hrmsSummary.totalCollected)}</div>
          <div className="kpi-sub">Target Pool: {formatCurrency(hrmsSummary.totalTarget)}</div>
        </div>
      </div>

      {/* HRMS Directory Search + Filter + Create Bar */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="toolbar" style={{ marginBottom: 12 }}>
          <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
            <Search size={15} style={{ position: 'absolute', left: 11, top: 10, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 34, width: '100%' }}
              placeholder="Search Employee Name, ID Code (AG/TL), Zone or Phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="toolbar-group">
            <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
              <button
                type="button"
                className={`btn btn-sm ${viewMode === 'cards' ? 'btn-primary' : 'btn-outline'}`}
                style={{ border: 'none', borderRadius: 0 }}
                onClick={() => setViewMode('cards')}
              >
                <LayoutGrid size={14} /> HRMS Cards
              </button>
              <button
                type="button"
                className={`btn btn-sm ${viewMode === 'table' ? 'btn-primary' : 'btn-outline'}`}
                style={{ border: 'none', borderRadius: 0 }}
                onClick={() => setViewMode('table')}
              >
                <TableIcon size={14} /> Table
              </button>
            </div>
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

        {/* Role Filter Chips */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: `All People (${tls.length + agents.length})` },
            ...(isOwner ? [{ key: 'tl', label: `Team Leaders (${tls.length})` }] : []),
            { key: 'agent', label: `Field Agents (${agents.length})` },
            { key: 'onduty', label: `Present / On Duty (${agents.filter((a) => a.is_active && (a.is_on_duty || a.today_punch_in)).length})` },
            { key: 'disabled', label: 'Disabled IDs' },
          ].map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={`hrms-tab-btn ${roleFilter === chip.key ? 'active' : ''}`}
              onClick={() => setRoleFilter(chip.key)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {banner && <div className="success-box">{banner}</div>}
      {error && <div className="error-box">{error}</div>}

      {loading ? (
        <div className="card">Loading HRMS People Directory...</div>
      ) : viewMode === 'cards' ? (
        <>
          {/* Team Leaders HRMS Grid */}
          {isOwner && filteredTls.length > 0 && (
            <div style={{ marginBottom: 22 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Award size={17} color="#d97706" /> Team Leaders ({filteredTls.length})
                </strong>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Click any Team Leader name to view full HRMS profile, team roster & recovery stats
                </span>
              </div>

              <div className="hrms-grid">
                {filteredTls.map((t) => {
                  const pct = getTargetPercent(t.team_collected_amount, t.monthly_target);
                  return (
                    <div key={t.id} className="hrms-card" onClick={() => openHrmsProfile(t.id)}>
                      <div className="hrms-card-accent tl" />
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <div className="hrms-avatar tl">
                          {getInitials(t.full_name)}
                          <span
                            className="hrms-status-dot"
                            style={{ background: t.is_active ? '#10b981' : '#dc2626' }}
                          />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.full_name}
                            </div>
                            <span className="badge badge-amber">{t.agent_code}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                            Team Leader · @{t.username}
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                            <span className={`badge ${t.is_active ? 'badge-green' : 'badge-red'}`}>
                              {t.is_active ? 'Active TL' : 'Disabled'}
                            </span>
                            <span className="badge badge-gray">{t.assigned_zone || 'All Zones'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="hrms-mini-stats">
                        <div>
                          <div className="hrms-mini-val">{t.team_agents_count}</div>
                          <div className="hrms-mini-lbl">Agents</div>
                        </div>
                        <div>
                          <div className="hrms-mini-val">{t.team_cases_count}</div>
                          <div className="hrms-mini-lbl">Cases</div>
                        </div>
                        <div>
                          <div className="hrms-mini-val" style={{ color: 'var(--success)' }}>
                            {formatCurrency(t.team_collected_amount)}
                          </div>
                          <div className="hrms-mini-lbl">Collected</div>
                        </div>
                      </div>

                      <div style={{ marginTop: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                          <span>Team Target: {formatCurrency(t.monthly_target)}</span>
                          <strong style={{ color: '#b45309' }}>{pct}%</strong>
                        </div>
                        <div className="hrms-progress-track">
                          <div className="hrms-progress-fill" style={{ width: `${pct}%`, background: '#d97706' }} />
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          View Full HRMS Profile <ChevronRight size={14} />
                        </span>
                        <div style={{ display: 'flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                          <button className="btn btn-outline btn-sm" onClick={(e) => openEdit(t, e)} title="Edit TL">
                            <Edit3 size={12} />
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={(e) => handleDeleteMember(t, e)} title="Delete TL">
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Field Agents HRMS Grid */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Users size={17} color="#2563eb" /> {isOwner ? `Field Agents (${filteredAgents.length})` : `My Team Agents (${filteredAgents.length})`}
              </strong>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Click any Agent name to view Attendance Selfie, KM, Assigned Loans & Photos
              </span>
            </div>

            {filteredAgents.length === 0 ? (
              <div className="card" style={{ color: 'var(--text-muted)' }}>
                No matching staff members found. Adjust your search/filter or click "Create Agent ID".
              </div>
            ) : (
              <div className="hrms-grid">
                {filteredAgents.map((a) => {
                  const pct = getTargetPercent(a.total_collected_amount, a.monthly_target);
                  const dotColor = !a.is_active ? '#dc2626' : a.is_on_duty || a.today_punch_in ? '#10b981' : '#f59e0b';
                  return (
                    <div key={a.id} className="hrms-card" onClick={() => openHrmsProfile(a.id)}>
                      <div className="hrms-card-accent" />
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <div className="hrms-avatar">
                          {a.today_selfie ? (
                            <img src={a.today_selfie} alt={a.full_name} />
                          ) : (
                            getInitials(a.full_name)
                          )}
                          <span className="hrms-status-dot" style={{ background: dotColor }} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {a.full_name}
                            </div>
                            <span className="badge badge-blue">{a.agent_code}</span>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                            Field Executive · {a.phone || `@${a.username}`}
                          </div>
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                            <span className={`badge ${!a.is_active ? 'badge-red' : a.today_punch_in ? 'badge-green' : a.is_on_duty ? 'badge-blue' : 'badge-amber'}`}>
                              {!a.is_active
                                ? 'Disabled'
                                : a.today_punch_in
                                  ? 'Present Today'
                                  : a.is_on_duty
                                    ? 'On Duty'
                                    : 'Not Punched'}
                            </span>
                            {a.tl_name && <span className="badge badge-gray">TL: {a.tl_name}</span>}
                            <span className="badge badge-gray">{a.assigned_zone || 'All Zones'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="hrms-mini-stats">
                        <div>
                          <div className="hrms-mini-val">{a.assigned_cases_count}</div>
                          <div className="hrms-mini-lbl">Loan IDs</div>
                        </div>
                        <div>
                          <div className="hrms-mini-val">{a.visits_today_count} / {a.total_visits_count}</div>
                          <div className="hrms-mini-lbl">Visits (Today)</div>
                        </div>
                        <div>
                          <div className="hrms-mini-val" style={{ color: 'var(--success)' }}>
                            {formatCurrency(a.total_collected_amount)}
                          </div>
                          <div className="hrms-mini-lbl">Recovered</div>
                        </div>
                      </div>

                      <div style={{ marginTop: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                          <span>Target: {formatCurrency(a.monthly_target)}</span>
                          <strong style={{ color: 'var(--primary)' }}>{pct}%</strong>
                        </div>
                        <div className="hrms-progress-track">
                          <div className="hrms-progress-fill" style={{ width: `${pct}%`, background: 'var(--primary)' }} />
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          View Full HRMS Profile <ChevronRight size={14} />
                        </span>
                        <div style={{ display: 'flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                          <button className="btn btn-outline btn-sm" onClick={(e) => openEdit(a, e)} title="Edit / Reset Password">
                            <Edit3 size={12} />
                          </button>
                          {isOwner && (
                            <button className="btn btn-danger btn-sm" onClick={(e) => handleDeleteMember(a, e)} title="Delete Agent ID">
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Classic Table View (Clickable Names -> HRMS Profile!) */
        <>
          {isOwner && filteredTls.length > 0 && (
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="toolbar" style={{ marginBottom: 10 }}>
                <strong>Team Leaders (TLs) — {filteredTls.length}</strong>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>TL ID</th>
                      <th>TL Name (Click for Profile)</th>
                      <th>Username</th>
                      <th>Zone</th>
                      <th>Team & Cases</th>
                      <th>Target / Collected</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTls.map((t) => (
                      <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => openHrmsProfile(t.id)}>
                        <td><code style={{ fontWeight: 700, color: '#92400e' }}>{t.agent_code}</code></td>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{t.full_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t.phone || 'No phone'}</div>
                        </td>
                        <td><code>{t.username}</code></td>
                        <td><span className="badge badge-amber">{t.assigned_zone || 'All Zones'}</span></td>
                        <td><strong>{t.team_agents_count}</strong> agents · {t.team_cases_count} cases</td>
                        <td>{formatCurrency(t.team_collected_amount)} / {formatCurrency(t.monthly_target)}</td>
                        <td><span className={`badge ${t.is_active ? 'badge-green' : 'badge-red'}`}>{t.is_active ? 'Active' : 'Disabled'}</span></td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={(e) => openEdit(t, e)}><Edit3 size={12} /></button>
                            <button className="btn btn-danger btn-sm" onClick={(e) => handleDeleteMember(t, e)}><Trash2 size={12} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <div className="toolbar" style={{ marginBottom: 10 }}>
              <strong>Field Agents — {filteredAgents.length}</strong>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Agent ID</th>
                    <th>Agent Name (Click for Profile)</th>
                    <th>Username</th>
                    {isOwner && <th>TL Name</th>}
                    <th>Zone</th>
                    <th>Cases & Overdue</th>
                    <th>Visits / Collected</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.map((a) => (
                    <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => openHrmsProfile(a.id)}>
                      <td><code style={{ fontWeight: 700, color: 'var(--primary)' }}>{a.agent_code}</code></td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{a.full_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.phone || 'No phone'}</div>
                      </td>
                      <td><code>{a.username}</code></td>
                      {isOwner && <td>{a.tl_name ? <span className="badge badge-amber">{a.tl_name}</span> : 'Direct'}</td>}
                      <td><span className="badge badge-blue">{a.assigned_zone || 'All Zones'}</span></td>
                      <td><strong>{a.assigned_cases_count}</strong> · {formatCurrency(a.assigned_overdue_total)}</td>
                      <td>{a.visits_today_count} today · {formatCurrency(a.total_collected_amount)}</td>
                      <td>
                        <span className={`badge ${a.is_active ? (a.today_punch_in || a.is_on_duty ? 'badge-green' : 'badge-amber') : 'badge-red'}`}>
                          {!a.is_active ? 'Disabled' : a.today_punch_in ? 'Present' : a.is_on_duty ? 'On Duty' : 'Off Duty'}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn-outline btn-sm" onClick={(e) => openEdit(a, e)}><Edit3 size={12} /></button>
                          {isOwner && <button className="btn btn-danger btn-sm" onClick={(e) => handleDeleteMember(a, e)}><Trash2 size={12} /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* HRMS 360° Employee Profile Modal */}
      {profileOpen && (
        <div className="modal-backdrop" onClick={() => setProfileOpen(false)}>
          <div className="modal" style={{ maxWidth: 940, width: '100%' }} onClick={(e) => e.stopPropagation()}>
            {profileLoading || !pMember ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                Loading full HRMS employee profile...
              </div>
            ) : (
              <div>
                {/* Hero Banner */}
                <div className={`hrms-hero ${pMember.role === 'tl' ? 'tl' : ''}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                      <div
                        className={`hrms-avatar ${pMember.role === 'tl' ? 'tl' : ''}`}
                        style={{ width: 68, height: 68, fontSize: 22, border: '2px solid rgba(255,255,255,0.4)' }}
                      >
                        {pStats.today_attendance?.punch_in_photo ? (
                          <img
                            src={pStats.today_attendance.punch_in_photo}
                            alt={pMember.full_name}
                            style={{ cursor: 'pointer' }}
                            onClick={() => setLightboxImg(pStats.today_attendance.punch_in_photo)}
                          />
                        ) : (
                          getInitials(pMember.full_name)
                        )}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h2 style={{ margin: 0, fontSize: 22, color: '#fff' }}>{pMember.full_name}</h2>
                          <span className="badge" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}>
                            {pMember.agent_code}
                          </span>
                          <span className="badge" style={{ background: pMember.is_active ? '#10b981' : '#ef4444', color: '#fff' }}>
                            {pMember.is_active ? (pMember.role === 'tl' ? 'Active Team Leader' : pMember.is_on_duty ? 'On Duty' : 'Active Agent') : 'Disabled'}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.82)', marginTop: 4 }}>
                          {pMember.role === 'tl'
                            ? `Team Leader · Manages ${pStats.team_agents_count || 0} Agents`
                            : `Field Recovery Agent · Reports to: ${pMember.tl_name ? `${pMember.tl_name} (${pMember.tl_code})` : 'Company Owner (Direct)'}`}
                        </div>
                        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12, color: 'rgba(255,255,255,0.9)' }}>
                          <span>@{pMember.username}</span>
                          {pMember.phone && (
                            <a href={`tel:${pMember.phone}`} style={{ color: '#93c5fd', textDecoration: 'none', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Phone size={12} /> {pMember.phone}
                            </a>
                          )}
                          <span>Zone: {pMember.assigned_zone || 'All Zones'}</span>
                          <span>Joined: {formatShortDate(pMember.created_at)}</span>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-sm"
                        style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', border: '1px solid rgba(255,255,255,0.3)' }}
                        onClick={() => openEdit(pMember)}
                      >
                        <Edit3 size={13} /> Edit / Password
                      </button>
                      <button
                        className="btn btn-sm"
                        style={{ background: pMember.is_active ? 'rgba(245,158,11,0.9)' : '#10b981', color: '#fff', border: 'none' }}
                        onClick={() => toggleActive(pMember)}
                      >
                        {pMember.is_active ? <><ShieldOff size={13} /> Disable</> : <><ShieldCheck size={13} /> Enable</>}
                      </button>
                      {isOwner && (
                        <button className="btn btn-danger btn-sm" onClick={() => handleDeleteMember(pMember)}>
                          <Trash2 size={13} /> Delete
                        </button>
                      )}
                      <button
                        className="btn btn-sm"
                        style={{ background: '#fff', color: '#0f172a' }}
                        onClick={() => setProfileOpen(false)}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4 HRMS KPI Cards */}
                <div className="kpi-grid" style={{ marginBottom: 14 }}>
                  <div className="card" style={{ padding: 12 }}>
                    <div className="kpi-label">{pMember.role === 'tl' ? 'Team Cases' : 'Assigned Loan IDs'}</div>
                    <div className="kpi-value" style={{ fontSize: 20 }}>
                      {pMember.role === 'tl' ? pStats.team_cases_count : pStats.assigned_cases}
                    </div>
                    <div className="kpi-sub" style={{ color: pStats.broken_ptp_count > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                      {pStats.broken_ptp_count > 0 ? `${pStats.broken_ptp_count} Broken PTP Alert(s)` : 'No Broken PTPs'}
                    </div>
                  </div>
                  <div className="card" style={{ padding: 12 }}>
                    <div className="kpi-label">Recovery vs Target</div>
                    <div className="kpi-value" style={{ fontSize: 20, color: 'var(--success)' }}>
                      {formatCurrency(pMember.role === 'tl' ? pStats.team_collected_amount : pStats.total_collected)}
                    </div>
                    <div className="kpi-sub">
                      Target: {formatCurrency(pMember.monthly_target)} (
                      {getTargetPercent(pMember.role === 'tl' ? pStats.team_collected_amount : pStats.total_collected, pMember.monthly_target)}%)
                    </div>
                  </div>
                  <div className="card" style={{ padding: 12 }}>
                    <div className="kpi-label">{pMember.role === 'tl' ? 'Team Attendance Today' : 'Today Attendance & KM'}</div>
                    <div className="kpi-value" style={{ fontSize: 20, color: 'var(--primary)' }}>
                      {pMember.role === 'tl'
                        ? `${pStats.team_present_today || 0} / ${pStats.team_agents_count || 0}`
                        : pStats.today_attendance
                          ? `${pStats.today_attendance.distance_km ?? 0} km`
                          : 'Absent / Off'}
                    </div>
                    <div className="kpi-sub">
                      {pMember.role === 'tl'
                        ? 'Agents punched in today'
                        : pStats.today_attendance
                          ? `In: ${formatDateTime(pStats.today_attendance.punch_in_at)}`
                          : 'No selfie punch-in today'}
                    </div>
                  </div>
                  <div className="card" style={{ padding: 12 }}>
                    <div className="kpi-label">Field Visits</div>
                    <div className="kpi-value" style={{ fontSize: 20 }}>
                      {pMember.role === 'tl' ? pStats.team_visits_today || 0 : pStats.visits_today || 0} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>today</span>
                    </div>
                    <div className="kpi-sub">
                      {pMember.role === 'tl' ? 'Logged by team today' : `${pStats.visits_total || 0} total lifetime visits`}
                    </div>
                  </div>
                </div>

                {/* Inner HRMS Tabs */}
                <div className="hrms-tabs">
                  <button className={`hrms-tab-btn ${profileTab === 'overview' ? 'active' : ''}`} onClick={() => setProfileTab('overview')}>
                    <UserCheck size={13} /> Overview & Hierarchy
                  </button>
                  <button className={`hrms-tab-btn ${profileTab === 'cases' ? 'active' : ''}`} onClick={() => setProfileTab('cases')}>
                    <Briefcase size={13} /> Assigned Loan IDs ({profileData.cases?.length || 0})
                  </button>
                  <button className={`hrms-tab-btn ${profileTab === 'attendance' ? 'active' : ''}`} onClick={() => setProfileTab('attendance')}>
                    <CalendarCheck size={13} /> Attendance & KM ({profileData.attendance?.length || 0})
                  </button>
                  <button className={`hrms-tab-btn ${profileTab === 'visits' ? 'active' : ''}`} onClick={() => setProfileTab('visits')}>
                    <Camera size={13} /> Visits & Photos ({profileData.visits?.length || 0})
                  </button>
                </div>

                {/* Tab 1: Overview */}
                {profileTab === 'overview' && (
                  <div>
                    <div className="form-grid" style={{ marginBottom: 14 }}>
                      <div className="card" style={{ padding: 14 }}>
                        <strong style={{ fontSize: 13, display: 'block', marginBottom: 10 }}>Employee Record & Access</strong>
                        <div style={{ fontSize: 13, lineHeight: 1.9 }}>
                          <div><span style={{ color: 'var(--text-muted)' }}>Employee / ID Code:</span> <strong>{pMember.agent_code}</strong></div>
                          <div><span style={{ color: 'var(--text-muted)' }}>Login Username:</span> <code>{pMember.username}</code></div>
                          <div><span style={{ color: 'var(--text-muted)' }}>Role:</span> <strong>{pMember.role === 'tl' ? 'Team Leader (Web Portal)' : 'Field Agent (Mobile App)'}</strong></div>
                          <div><span style={{ color: 'var(--text-muted)' }}>Assigned Zone / Pincodes:</span> <strong>{pMember.assigned_zone || 'All Zones'}</strong></div>
                          <div><span style={{ color: 'var(--text-muted)' }}>Mobile Number:</span> <strong>{pMember.phone || 'Not provided'}</strong></div>
                        </div>
                      </div>
                      <div className="card" style={{ padding: 14 }}>
                        <strong style={{ fontSize: 13, display: 'block', marginBottom: 10 }}>Live Status & Portfolio Summary</strong>
                        <div style={{ fontSize: 13, lineHeight: 1.9 }}>
                          <div>
                            <span style={{ color: 'var(--text-muted)' }}>Pending Overdue Pool:</span>{' '}
                            <strong style={{ color: 'var(--danger)' }}>
                              {formatCurrency(pMember.role === 'tl' ? pStats.team_overdue_total : pStats.total_overdue)}
                            </strong>
                          </div>
                          <div><span style={{ color: 'var(--text-muted)' }}>Monthly Target:</span> <strong>{formatCurrency(pMember.monthly_target)}</strong></div>
                          <div>
                            <span style={{ color: 'var(--text-muted)' }}>Last GPS Ping:</span>{' '}
                            <strong>{pMember.last_ping_at ? formatDateTime(pMember.last_ping_at) : 'No ping recorded'}</strong>
                          </div>
                          {pMember.latitude && pMember.longitude && (
                            <div>
                              <a
                                href={`https://maps.google.com/?q=${pMember.latitude},${pMember.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: 'var(--primary)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <MapPin size={13} /> Open Last Known Location on Google Maps
                              </a>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {pMember.role === 'tl' && (
                      <div className="card" style={{ padding: 14 }}>
                        <strong style={{ fontSize: 13, display: 'block', marginBottom: 10 }}>
                          Reporting Agents Under {pMember.full_name} ({profileData.team_members?.length || 0})
                        </strong>
                        {(!profileData.team_members || profileData.team_members.length === 0) ? (
                          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No agents assigned to this TL yet.</div>
                        ) : (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                            {profileData.team_members.map((tm) => (
                              <div
                                key={tm.id}
                                className="agent-card"
                                onClick={() => openHrmsProfile(tm.id)}
                                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                              >
                                <div>
                                  <div style={{ fontWeight: 700, fontSize: 13 }}>{tm.full_name}</div>
                                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{tm.agent_code} · {tm.assigned_cases_count} cases</div>
                                  <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 700 }}>
                                    Collected: {formatCurrency(tm.total_collected_amount)}
                                  </div>
                                </div>
                                <ChevronRight size={15} color="#2563eb" />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 2: Assigned Loan Cases */}
                {profileTab === 'cases' && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Loan ID</th>
                          <th>Borrower</th>
                          <th>Bank / Bucket</th>
                          <th>Overdue</th>
                          <th>Paid</th>
                          <th>Status</th>
                          <th>PTP Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!profileData.cases || profileData.cases.length === 0) ? (
                          <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No loan cases assigned yet.</td></tr>
                        ) : profileData.cases.map((c) => (
                          <tr key={c.id}>
                            <td><code style={{ fontWeight: 700, color: 'var(--primary)' }}>{c.loan_account_no}</code></td>
                            <td>
                              <div style={{ fontWeight: 700 }}>{c.borrower_name}</div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.phone || c.city}</div>
                            </td>
                            <td>{c.bank_nbfc || '—'} · <span className="badge badge-blue">{c.bucket_dpd}</span></td>
                            <td style={{ fontWeight: 700 }}>{formatCurrency(c.overdue_amount)}</td>
                            <td style={{ color: 'var(--success)', fontWeight: 700 }}>{formatCurrency(c.total_collected)}</td>
                            <td><span className="badge badge-gray">{c.status}</span></td>
                            <td>{c.ptp_date || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Tab 3: Attendance & KM */}
                {profileTab === 'attendance' && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          {pMember.role === 'tl' && <th>Agent</th>}
                          <th>Punch-In Selfie</th>
                          <th>In / Out Time</th>
                          <th>GPS</th>
                          <th>Visits</th>
                          <th>KM Traveled</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!profileData.attendance || profileData.attendance.length === 0) ? (
                          <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>No attendance records yet.</td></tr>
                        ) : profileData.attendance.map((r) => (
                          <tr key={r.id}>
                            <td><strong>{r.work_date}</strong></td>
                            {pMember.role === 'tl' && <td>{r.agent_name} ({r.agent_code})</td>}
                            <td>
                              {r.punch_in_photo ? (
                                <img
                                  src={r.punch_in_photo}
                                  alt="Selfie"
                                  className="visit-thumb"
                                  onClick={() => setLightboxImg(r.punch_in_photo)}
                                />
                              ) : '—'}
                            </td>
                            <td>
                              <div style={{ fontSize: 12 }}>In: {formatDateTime(r.punch_in_at)}</div>
                              {r.punch_out_at && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Out: {formatDateTime(r.punch_out_at)}</div>}
                            </td>
                            <td>
                              {r.punch_in_lat && r.punch_in_lng ? (
                                <a href={`https://maps.google.com/?q=${r.punch_in_lat},${r.punch_in_lng}`} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--primary)' }}>
                                  View Map
                                </a>
                              ) : '—'}
                            </td>
                            <td>{r.visits_count ?? 0}</td>
                            <td><span className="badge badge-blue">{r.distance_km ?? 0} km</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Tab 4: Field Visits & Photo Proofs */}
                {profileTab === 'visits' && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Photo</th>
                          <th>Date & Time</th>
                          <th>Loan ID / Borrower</th>
                          <th>Disposition</th>
                          <th>Source & Site Check</th>
                          <th>Collected</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!profileData.visits || profileData.visits.length === 0) ? (
                          <tr><td colSpan={6} style={{ color: 'var(--text-muted)' }}>No field visits logged yet.</td></tr>
                        ) : profileData.visits.map((v) => (
                          <tr key={v.id}>
                            <td>
                              {v.photo_path ? (
                                <img src={v.photo_path} alt="Visit" className="visit-thumb" onClick={() => setLightboxImg(v.photo_path)} />
                              ) : '—'}
                            </td>
                            <td style={{ fontSize: 12 }}>{formatDateTime(v.visited_at)}</td>
                            <td>
                              <div style={{ fontWeight: 700, fontFamily: 'monospace' }}>{v.loan_account_no}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{v.borrower_name}</div>
                            </td>
                            <td><span className="badge badge-blue">{v.visit_status}</span></td>
                            <td>
                              <span className={`badge ${v.capture_source === 'gallery' ? 'badge-amber' : 'badge-green'}`}>
                                {v.capture_source === 'gallery' ? 'Gallery' : 'Live Camera'}
                              </span>
                              {v.distance_from_case_m != null && (
                                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                                  {Number(v.distance_from_case_m) <= 250 ? `On-Site (${v.distance_from_case_m}m)` : `${v.distance_from_case_m}m away`}
                                </div>
                              )}
                            </td>
                            <td>
                              <strong style={{ color: 'var(--success)' }}>{formatCurrency(v.collected_amount)}</strong>
                              {v.receipt_no && <div style={{ fontSize: 11, fontFamily: 'monospace' }}>{v.receipt_no}</div>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxImg && (
        <div className="modal-backdrop" onClick={() => setLightboxImg('')} style={{ zIndex: 1100 }}>
          <img
            src={lightboxImg}
            alt="Full Preview"
            style={{ maxWidth: '92vw', maxHeight: '90vh', borderRadius: 10, boxShadow: '0 20px 50px rgba(0,0,0,0.5)' }}
          />
        </div>
      )}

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
        <div className="modal-backdrop" onClick={() => setEditMember(null)} style={{ zIndex: 1050 }}>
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
