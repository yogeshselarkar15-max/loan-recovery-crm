import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiRequest, saveAuth } from '../api';

export default function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      if (!['admin', 'owner', 'tl'].includes(data.user.role)) {
        throw new Error('Field Agents should sign in using the RecoverTrack Agent Android App.');
      }
      saveAuth(data.token, data.user);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <div className="brand-icon" style={{ width: 44, height: 44 }}>
            <ShieldCheck size={24} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>RecoverTrack LOS & CRM</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
              Owner & Team Leader (TL) Web Portal
            </p>
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-field" style={{ marginBottom: 14 }}>
            <label>Owner / TL ID or Username</label>
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g., admin or TL001"
              required
            />
          </div>
          <div className="form-field" style={{ marginBottom: 18 }}>
            <label>Password</label>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
          </div>
          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: 11 }} disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In to Portal'}
          </button>
        </form>

        <div style={{ marginTop: 16, fontSize: 12, color: '#64748b', textAlign: 'center' }}>
          Owner & TL access here · Field Agents use Android APK
        </div>
      </div>
    </div>
  );
}
