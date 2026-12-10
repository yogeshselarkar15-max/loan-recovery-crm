import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { RefreshCw, Navigation, Battery, MapPin } from 'lucide-react';
import { apiRequest, formatDateTime, formatCurrency } from '../api';

export default function LiveTrackingTab() {
  const mapRef = useRef(null);
  const leafletMap = useRef(null);
  const layerGroup = useRef(null);

  const [agents, setAgents] = useState([]);
  const [selectedAgentId, setSelectedAgentId] = useState(null);
  const [dateFilter, setDateFilter] = useState(() => new Date().toISOString().slice(0, 10));
  const [history, setHistory] = useState({ trail: [], visits: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadLive() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/locations/live');
      setAgents(res.agents);
      if (!selectedAgentId && res.agents.length > 0) {
        const withLoc = res.agents.find((a) => a.latitude && a.longitude);
        if (withLoc) setSelectedAgentId(withLoc.id);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLive();
    const timer = setInterval(loadLive, 20000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedAgentId) return;
    apiRequest(`/api/locations/history/${selectedAgentId}?date=${dateFilter}`)
      .then(setHistory)
      .catch((err) => setError(err.message));
  }, [selectedAgentId, dateFilter]);

  useEffect(() => {
    if (!mapRef.current || leafletMap.current) return;
    const map = L.map(mapRef.current).setView([28.6139, 77.2090], 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layerGroup.current = L.layerGroup().addTo(map);
    leafletMap.current = map;

    return () => {
      map.remove();
      leafletMap.current = null;
    };
  }, []);

  useEffect(() => {
    const map = leafletMap.current;
    const group = layerGroup.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];

    // Draw live markers for all agents with GPS coordinates
    agents.forEach((a) => {
      if (a.latitude && a.longitude) {
        const color = a.is_on_duty ? '#059669' : '#64748b';
        const marker = L.circleMarker([a.latitude, a.longitude], {
          radius: a.id === selectedAgentId ? 11 : 8,
          fillColor: color,
          color: '#ffffff',
          weight: 2,
          fillOpacity: 0.95,
        });
        marker.bindPopup(`
          <strong>${a.full_name} (${a.agent_code})</strong><br/>
          Status: ${a.is_on_duty ? 'On Duty' : 'Off Duty'}<br/>
          Visits Today: ${a.visits_today}<br/>
          Last Ping: ${formatDateTime(a.last_ping_at)}
        `);
        marker.on('click', () => setSelectedAgentId(a.id));
        marker.addTo(group);
        bounds.push([a.latitude, a.longitude]);
      }
    });

    // Draw selected agent's route polyline
    if (history.trail && history.trail.length > 0) {
      const coords = history.trail.map((p) => [p.latitude, p.longitude]);
      L.polyline(coords, { color: '#2563eb', weight: 4, opacity: 0.75, dashArray: '6, 6' }).addTo(group);
      coords.forEach((pt) => bounds.push(pt));
    }

    // Draw selected agent's geotagged visit pins
    if (history.visits && history.visits.length > 0) {
      history.visits.forEach((v) => {
        if (v.latitude && v.longitude) {
          const vMarker = L.circleMarker([v.latitude, v.longitude], {
            radius: 7,
            fillColor: '#d97706',
            color: '#fff',
            weight: 2,
            fillOpacity: 1,
          });
          vMarker.bindPopup(`
            <strong>Visit: ${v.borrower_name}</strong><br/>
            ${v.loan_account_no} · <b>${v.visit_status}</b><br/>
            ${v.collected_amount > 0 ? `Collected: ${formatCurrency(v.collected_amount)}<br/>` : ''}
            ${v.photo_path ? `<img src="${v.photo_path}" style="width:140px;margin-top:6px;border-radius:6px;" />` : ''}
          `);
          vMarker.addTo(group);
          bounds.push([v.latitude, v.longitude]);
        }
      });
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }
  }, [agents, history, selectedAgentId]);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId);

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-group">
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Auto-refreshes every 20s · Green = On Duty · Blue Dashed = Route Trail · Amber = Visit Photo Pin
          </span>
        </div>
        <div className="toolbar-group">
          <input
            type="date"
            className="input"
            style={{ width: 160 }}
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
          <button className="btn btn-outline" onClick={loadLive}>
            <RefreshCw size={15} /> Refresh Map
          </button>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <div className="map-layout">
        <div className="map-sidebar">
          {loading && agents.length === 0 ? (
            <div className="card">Loading agents...</div>
          ) : agents.length === 0 ? (
            <div className="card">No active field agents yet. Create Agent IDs in the Agents tab.</div>
          ) : agents.map((a) => (
            <div
              key={a.id}
              className={`agent-card ${selectedAgentId === a.id ? 'selected' : ''}`}
              onClick={() => setSelectedAgentId(a.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>{a.full_name}</strong>
                <span className={`badge ${a.is_on_duty ? 'badge-green' : 'badge-gray'}`}>
                  {a.is_on_duty ? 'On Duty' : 'Off Duty'}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {a.agent_code} · {a.assigned_zone || 'No Zone'}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 8, color: 'var(--text-muted)' }}>
                <span><Navigation size={11} /> {a.visits_today} visits today</span>
                {a.battery_level != null && <span><Battery size={11} /> {Math.round(a.battery_level)}%</span>}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {a.latitude && a.longitude ? (
                  <span style={{ color: 'var(--primary)' }}>
                    <MapPin size={11} /> Last ping: {formatDateTime(a.last_ping_at)}
                  </span>
                ) : (
                  'Waiting for GPS ping from phone app'
                )}
              </div>
            </div>
          ))}

          {selectedAgent && (
            <div className="card" style={{ marginTop: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                Route Summary ({dateFilter})
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                GPS Pings: <strong>{history.trail.length}</strong> · Field Visits: <strong>{history.visits.length}</strong>
              </div>
            </div>
          )}
        </div>

        <div className="map-container" ref={mapRef} />
      </div>
    </div>
  );
}
