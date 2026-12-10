import React, { useState } from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  Upload,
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
import UploadTab from './components/UploadTab';
import LiveTrackingTab from './components/LiveTrackingTab';
import VisitsTab from './components/VisitsTab';
import AgentsTab from './components/AgentsTab';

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

  const isOwner = user.role === 'admin' || user.role === 'owner';

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'cases', label: 'Loan IDs & Data', icon: FolderKanban },
    { id: 'upload', label: 'Upload Loan Data', icon: Upload },
    { id: 'agents', label: isOwner ? 'TLs & Agent IDs' : 'My Team Agents', icon: Users },
    { id: 'tracking', label: 'Live Agent Map', icon: MapPinned },
    { id: 'visits', label: 'Visit Photos & Receipts', icon: Camera },
  ];

  const currentNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <ShieldCheck size={20} />
          </div>
          <div>
            <div className="brand-title">RecoverTrack</div>
            <div className="brand-sub">{isOwner ? 'Owner LOS Portal' : 'Team Leader Portal'}</div>
          </div>
        </div>

        <nav style={{ flex: 1 }}>
          {navItems.map((item) => {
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
          <div style={{ color: '#94a3b8', marginBottom: 10 }}>
            {user.agent_code} · {isOwner ? 'Company Owner' : 'Team Leader'}
          </div>
          <button className="nav-btn" style={{ padding: '8px 10px', color: '#fca5a5' }} onClick={handleLogout}>
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <h1>{currentNav.label}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className={`badge ${isOwner ? 'badge-blue' : 'badge-amber'}`}>
              {isOwner ? 'OWNER ACCESS (ALL TEAMS)' : `TL ACCESS (${user.agent_code})`}
            </span>
          </div>
        </header>

        <main className="content">
          {activeTab === 'dashboard' && <DashboardTab user={user} onNavigate={setActiveTab} />}
          {activeTab === 'cases' && <CasesTab user={user} onNavigate={setActiveTab} />}
          {activeTab === 'upload' && <UploadTab user={user} onNavigate={setActiveTab} />}
          {activeTab === 'tracking' && <LiveTrackingTab user={user} />}
          {activeTab === 'visits' && <VisitsTab user={user} />}
          {activeTab === 'agents' && <AgentsTab user={user} />}
        </main>
      </div>
    </div>
  );
}
