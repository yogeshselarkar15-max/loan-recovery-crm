import React, { useState } from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  MapPinned,
  Camera,
  Users,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { clearAuth, getStoredUser, getToken } from './api';
import LoginPage from './components/LoginPage';
import DashboardTab from './components/DashboardTab';
import CasesTab from './components/CasesTab';
import LiveTrackingTab from './components/LiveTrackingTab';
import VisitsTab from './components/VisitsTab';
import AgentsTab from './components/AgentsTab';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'CRM Dashboard', icon: LayoutDashboard },
  { id: 'cases', label: 'Loan Data & Segregation', icon: FolderKanban },
  { id: 'tracking', label: 'Live Agent Map', icon: MapPinned },
  { id: 'visits', label: 'Visit Photos & Logs', icon: Camera },
  { id: 'agents', label: 'Agent IDs & Access', icon: Users },
];

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getStoredUser() : null));
  const [activeTab, setActiveTab] = useState('dashboard');

  function handleLogout() {
    clearAuth();
    setUser(null);
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />;
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <ShieldCheck size={20} />
          </div>
          <div>
            <div className="brand-title">RecoverTrack</div>
            <div className="brand-sub">Loan Recovery CRM</div>
          </div>
        </div>

        <nav style={{ flex: 1 }}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div style={{ color: '#fff', fontWeight: 600 }}>{user.full_name}</div>
          <div style={{ color: '#94a3b8', marginBottom: 10 }}>{user.agent_code} · Admin</div>
          <button className="nav-btn" style={{ padding: '8px 10px', color: '#fca5a5' }} onClick={handleLogout}>
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <h1>{currentNav.label}</h1>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Connected to Live Recovery Backend
          </div>
        </header>

        <main className="content">
          {activeTab === 'dashboard' && <DashboardTab onNavigate={setActiveTab} />}
          {activeTab === 'cases' && <CasesTab />}
          {activeTab === 'tracking' && <LiveTrackingTab />}
          {activeTab === 'visits' && <VisitsTab />}
          {activeTab === 'agents' && <AgentsTab />}
        </main>
      </div>
    </div>
  );
}
