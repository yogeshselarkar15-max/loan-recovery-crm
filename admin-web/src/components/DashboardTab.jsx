import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  FolderKanban,
  Upload,
  Users,
  MapPinned,
  Camera,
  Smartphone,
  UserCheck,
  AlertTriangle,
  ArrowRight,
  Copy,
} from 'lucide-react';
import { apiRequest, formatCurrency } from '../api';

export default function DashboardTab({ user, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isOwner = user.role === 'admin' || user.role === 'owner';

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

  const { kpis } = data;
  const totalPool = (Number(kpis.total_overdue) || 0) + (Number(kpis.total_collected) || 0);
  const recoveryPct = totalPool > 0 ? Math.round(((Number(kpis.total_collected) || 0) / totalPool) * 100) : 0;

  const quickSections = [
    {
      id: 'cases',
      title: 'Loan IDs & Data Segregation',
      desc: 'View Loan IDs, Customer Names, TL Names, Agent Names, filter & assign or delete data',
      icon: FolderKanban,
      color: '#2563eb',
      stat: `${kpis.total_cases} Loan IDs`,
    },
    {
      id: 'upload',
      title: 'Upload Loan Data',
      desc: 'Bulk upload Excel / CSV sheets or add individual Loan IDs manually',
      icon: Upload,
      color: '#059669',
      stat: `${kpis.unassigned_cases} Unassigned`,
    },
    {
      id: 'agents',
      title: isOwner ? 'TLs & Agent IDs' : 'My Team Agents',
      desc: isOwner
        ? 'Create, edit, disable, or delete Team Leader (TL) & Field Agent IDs'
        : 'Manage Field Agent IDs and targets in your team',
      icon: Users,
      color: '#d97706',
      stat: `${kpis.active_agents} Active Agents`,
    },
    {
      id: 'attendance',
      title: 'Daily Attendance & KM',
      desc: 'Verify Agent Selfie Punch-In / Punch-Out, working hours & daily KM traveled',
      icon: UserCheck,
      color: '#db2777',
      stat: `${kpis.attendance_today_count || 0} Present Today`,
    },
    {
      id: 'tracking',
      title: 'Live Agent Map',
      desc: 'Track real-time field GPS locations, today’s routes & visit pins',
      icon: MapPinned,
      color: '#7c3aed',
      stat: `${kpis.on_duty_agents} On Duty Now`,
    },
    {
      id: 'visits',
      title: 'Visit Photos & Receipts',
      desc: 'Verify watermarked visit photos, site distance check & collection receipts',
      icon: Camera,
      color: '#0891b2',
      stat: `${kpis.visits_today} Visits Today`,
    },
  ];

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-group">
          <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            {isOwner
              ? 'Executive Dashboard — click any metric or card below to open details'
              : `Team Leader (${user.agent_code}) Dashboard — click any section to manage your team`}
          </span>
        </div>
        <div className="toolbar-group">
          {isOwner && kpis.total_cases === 0 && (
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

      {/* Broken PTP Escalation Alert Banner */}
      {kpis.ptp_overdue > 0 && (
        <div
          className="error-box"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderWidth: 2,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={20} />
            <div>
              <strong>BROKEN PTP ALERT ({kpis.ptp_overdue} Escalated Cases):</strong>{' '}
              Customers missed their promised payment dates and need immediate TL / Agent follow-up.
            </div>
          </div>
          <button
            className="btn btn-danger btn-sm"
            style={{ background: '#dc2626', color: '#fff', borderColor: '#dc2626' }}
            onClick={() => onNavigate('cases', { ptp_filter: 'overdue' })}
          >
            View Broken PTPs <ArrowRight size={14} />
          </button>
        </div>
      )}

      {/* Clean KPI Overview Cards */}
      <div className="kpi-grid">
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('cases')}>
          <div className="kpi-label">Total Loan IDs</div>
          <div className="kpi-value">{kpis.total_cases}</div>
          <div className="kpi-sub">{kpis.unassigned_cases} unassigned</div>
        </div>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('cases')}>
          <div className="kpi-label">Pending Overdue</div>
          <div className="kpi-value">{formatCurrency(kpis.total_overdue)}</div>
          <div className="kpi-sub">Total POS: {formatCurrency(kpis.total_outstanding)}</div>
        </div>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('visits')}>
          <div className="kpi-label">Total Recovered</div>
          <div className="kpi-value" style={{ color: 'var(--success)' }}>{formatCurrency(kpis.total_collected)}</div>
          <div className="kpi-sub">Today: {formatCurrency(kpis.collected_today)} ({recoveryPct}% pool)</div>
        </div>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('attendance')}>
          <div className="kpi-label">Attendance & Field</div>
          <div className="kpi-value">{kpis.attendance_today_count || 0} / {kpis.active_agents}</div>
          <div className="kpi-sub">{kpis.on_duty_agents} live GPS · {kpis.visits_today} visits</div>
        </div>
        <div
          className="card"
          style={{ cursor: 'pointer', borderColor: kpis.ptp_overdue > 0 ? '#fecaca' : undefined }}
          onClick={() => onNavigate('cases', kpis.ptp_overdue > 0 ? { ptp_filter: 'overdue' } : null)}
        >
          <div className="kpi-label">PTP & Broken Alerts</div>
          <div className="kpi-value" style={{ color: kpis.ptp_overdue > 0 ? 'var(--danger)' : 'var(--warning)' }}>
            {kpis.ptp_overdue > 0 ? `${kpis.ptp_overdue} Broken` : `${kpis.ptp_due_today} Today`}
          </div>
          <div className="kpi-sub">
            {kpis.ptp_due_today} due today · {kpis.pending_settlements || 0} settlements
          </div>
        </div>
      </div>

      {/* Recovery Progress Bar */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
          <span>Overall Recovery Progress</span>
          <span style={{ color: 'var(--success)' }}>{recoveryPct}% Recovered</span>
        </div>
        <div style={{ height: 10, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
          <div style={{ width: `${recoveryPct}%`, height: '100%', background: 'linear-gradient(90deg, #2563eb, #059669)' }} />
        </div>
      </div>

      {/* Clean Navigation Hub Cards */}
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 10 }}>
        Open Sections
      </div>
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        {quickSections.map((sec) => {
          const Icon = sec.icon;
          return (
            <div
              key={sec.id}
              className="card"
              style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}
              onClick={() => onNavigate(sec.id)}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <div style={{ width: 38, height: 38, borderRadius: 9, background: `${sec.color}18`, color: sec.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={20} />
                  </div>
                  <span className="badge badge-gray">{sec.stat}</span>
                </div>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{sec.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>{sec.desc}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: sec.color }}>
                Open <ArrowRight size={14} />
              </div>
            </div>
          );
        })}

        {/* Agent Android App (.apk) Download Card */}
        <div
          className="card"
          style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12, borderColor: '#bbf7d0', background: '#f0fdf4' }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ width: 38, height: 38, borderRadius: 9, background: '#05966920', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Smartphone size={20} />
              </div>
              <span className="badge badge-green">Android APK</span>
            </div>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Agent Mobile App (.apk)</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Download or share the Android app link with your field agents on WhatsApp
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <a
              href="/download"
              target="_blank"
              rel="noreferrer"
              className="btn btn-success btn-sm"
              style={{ textDecoration: 'none' }}
            >
              Download APK <ArrowRight size={13} />
            </a>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                const url = `${window.location.origin}/download`;
                navigator.clipboard?.writeText(url);
                setMessage(`Copied Agent App link: ${url}`);
              }}
            >
              <Copy size={13} /> Copy Link
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
