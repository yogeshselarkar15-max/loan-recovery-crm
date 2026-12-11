import React, { useState } from 'react';
import { Home, LogOut, ShieldCheck } from 'lucide-react';
import { clearAuth, getStoredUser, getToken } from './api';
import LoginPage from './components/LoginPage';
import DashboardTab from './components/DashboardTab';
import CasesTab from './components/CasesTab';
import UploadTab from './components/UploadTab';
import LiveTrackingTab from './components/LiveTrackingTab';
import VisitsTab from './components/VisitsTab';
import AgentsTab from './components/AgentsTab';
import AttendanceTab from './components/AttendanceTab';

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getStoredUser() : null));
  const [activeTab, setActiveTab] = useState('dashboard');
  const [casesInitialFilter, setCasesInitialFilter] = useState(null);

  function handleLogout() {
    clearAuth();
    setUser(null);
  }

  function navigateTo(tab, filterPreset = null) {
    setCasesInitialFilter(filterPreset);
    setActiveTab(tab);
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />;
  }

  const isOwner = user.role === 'admin' || user.role === 'owner';

  const titles = {
    dashboard: 'Dashboard',
    cases: 'Loan IDs & Data Segregation',
    upload: 'Upload Loan Data',
    agents: isOwner ? 'TLs & Agent IDs' : 'My Team Agents',
    tracking: 'Live Agent Map',
    visits: 'Visit Photos & Receipts',
    attendance: 'Daily Attendance & KM',
  };

  return (
    <div className="layout-single">
      <header className="topbar">
        <div className="toolbar-group">
          {activeTab !== 'dashboard' && (
            <button
              className="btn btn-primary"
              onClick={() => navigateTo('dashboard')}
              title="Back to Dashboard Home"
            >
              <Home size={16} /> Home
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-icon" style={{ width: 34, height: 34 }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 17 }}>{titles[activeTab] || 'Dashboard'}</h1>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                RecoverTrack · {isOwner ? 'Owner LOS Portal' : 'Team Leader Portal'}
              </div>
            </div>
          </div>
        </div>

        <div className="toolbar-group">
          <span className={`badge ${isOwner ? 'badge-blue' : 'badge-amber'}`}>
            {isOwner ? 'OWNER ACCESS' : `TL (${user.agent_code})`}
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            {user.full_name}
          </span>
          <button className="btn btn-outline btn-sm" onClick={handleLogout}>
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </header>

      <main className="content" style={{ maxWidth: 1400, width: '100%', margin: '0 auto' }}>
        {activeTab === 'dashboard' && <DashboardTab user={user} onNavigate={navigateTo} />}
        {activeTab === 'cases' && <CasesTab user={user} initialFilter={casesInitialFilter} />}
        {activeTab === 'upload' && <UploadTab user={user} />}
        {activeTab === 'tracking' && <LiveTrackingTab user={user} />}
        {activeTab === 'visits' && <VisitsTab user={user} />}
        {activeTab === 'agents' && <AgentsTab user={user} />}
        {activeTab === 'attendance' && <AttendanceTab user={user} />}
      </main>
    </div>
  );
}
