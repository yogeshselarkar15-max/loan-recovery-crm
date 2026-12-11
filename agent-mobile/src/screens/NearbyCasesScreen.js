import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Linking,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, formatCurrency } from '../services/api';
import { getCurrentGpsPosition } from '../services/location';

const RADIUS_OPTIONS = [
  { key: '2', label: '2 km' },
  { key: '5', label: '5 km' },
  { key: '10', label: '10 km' },
  { key: 'all', label: 'All' },
];

export default function NearbyCasesScreen({ onOpenCase }) {
  const [radiusKm, setRadiusKm] = useState('10');
  const [coords, setCoords] = useState(null);
  const [cases, setCases] = useState([]);
  const [routeUrl, setRouteUrl] = useState('');
  const [locatedCount, setLocatedCount] = useState(0);
  const [unlocatedCount, setUnlocatedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadNearby = useCallback(async (selectedRadius = radiusKm) => {
    setLoading(true);
    setError('');
    try {
      const gps = await getCurrentGpsPosition();
      setCoords(gps);
      const qs = new URLSearchParams({
        lat: String(gps.latitude),
        lng: String(gps.longitude),
        radius_km: selectedRadius,
      });
      const res = await apiFetch(`/api/cases/nearby?${qs.toString()}`);
      setCases(res.cases || []);
      setRouteUrl(res.route_url || '');
      setLocatedCount(res.located_count || 0);
      setUnlocatedCount(res.unlocated_count || 0);
    } catch (err) {
      setError(err?.message || 'Unable to fetch nearby cases. Please enable GPS.');
    } finally {
      setLoading(false);
    }
  }, [radiusKm]);

  useEffect(() => {
    loadNearby(radiusKm);
  }, [radiusKm, loadNearby]);

  function openSingleNavigate(item) {
    if (item.latitude != null && item.longitude != null) {
      Linking.openURL(
        `https://www.google.com/maps/dir/?api=1&destination=${item.latitude},${item.longitude}&travelmode=driving`
      );
      return;
    }
    const query = encodeURIComponent(`${item.address || ''} ${item.city || ''} ${item.pincode || ''}`);
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`);
  }

  function openMultiStopRoute() {
    if (!routeUrl) {
      Alert.alert('No Route Available', 'No located borrower stops found in this radius yet.');
      return;
    }
    Linking.openURL(routeUrl);
  }

  return (
    <View style={styles.container}>
      {/* GPS + Radius Selector */}
      <View style={styles.gpsHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.gpsTitle}>Nearby Defaulters & Route Planner</Text>
          <Text style={styles.gpsSub}>
            {coords
              ? `GPS: ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)} · ${locatedCount} located`
              : 'Locking current GPS...'}
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={() => loadNearby(radiusKm)}>
          <Ionicons name="locate" size={18} color="#2563eb" />
        </TouchableOpacity>
      </View>

      <View style={styles.radiusRow}>
        {RADIUS_OPTIONS.map((opt) => {
          const active = radiusKm === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setRadiusKm(opt.key)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {routeUrl ? (
        <TouchableOpacity style={styles.routeBtn} onPress={openMultiStopRoute}>
          <Ionicons name="map" size={18} color="#fff" />
          <Text style={styles.routeBtnText}>
            Start Multi-Stop Route ({Math.min(locatedCount, 8)} stops)
          </Text>
        </TouchableOpacity>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading && cases.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#2563eb" />
          <Text style={styles.loadingText}>Finding nearest borrowers around you...</Text>
        </View>
      ) : (
        <FlatList
          data={cases}
          keyExtractor={(item) => String(item.id)}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => loadNearby(radiusKm)} />}
          contentContainerStyle={{ paddingBottom: 24 }}
          ListEmptyComponent={
            <Text style={styles.empty}>
              No borrowers found within {radiusKm === 'all' ? 'your assigned cases' : `${radiusKm} km`}.
              {unlocatedCount > 0 ? ` (${unlocatedCount} cases without GPS yet — tap "All" to see them.)` : ''}
            </Text>
          }
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.card} onPress={() => onOpenCase(item)}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{item.borrower_name}</Text>
                  <Text style={styles.meta}>
                    {item.loan_account_no} · {item.bank_nbfc || 'Loan'} ({item.bucket_dpd})
                  </Text>
                </View>
                <View style={styles.distBadge}>
                  <Ionicons name="navigate-circle" size={13} color="#0369a1" />
                  <Text style={styles.distText}>
                    {item.distance_km != null ? `${item.distance_km} km` : 'No GPS'}
                  </Text>
                </View>
              </View>

              <Text style={styles.address} numberOfLines={2}>
                {item.address}, {item.city} {item.pincode}
              </Text>

              {item.broken_ptp_days > 0 ? (
                <View style={styles.brokenTag}>
                  <Ionicons name="warning" size={12} color="#dc2626" />
                  <Text style={styles.brokenTagText}>
                    BROKEN PTP · {item.broken_ptp_days}d late ({item.escalation_level})
                  </Text>
                </View>
              ) : null}

              <View style={styles.amountRow}>
                <Text style={styles.overdue}>Overdue: {formatCurrency(item.overdue_amount)}</Text>
                <Text style={styles.statusTag}>{item.status}</Text>
              </View>

              <View style={styles.actionRow}>
                {item.phone ? (
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={() => Linking.openURL(`tel:${item.phone}`)}
                  >
                    <Ionicons name="call" size={15} color="#2563eb" />
                    <Text style={styles.actionText}>Call</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={styles.actionBtn} onPress={() => openSingleNavigate(item)}>
                  <Ionicons name="navigate" size={15} color="#059669" />
                  <Text style={[styles.actionText, { color: '#059669' }]}>Directions</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.actionBtn, styles.visitBtn]} onPress={() => onOpenCase(item)}>
                  <Ionicons name="camera" size={15} color="#fff" />
                  <Text style={[styles.actionText, { color: '#fff' }]}>Visit</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9', padding: 12 },
  gpsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  gpsTitle: { fontSize: 13, fontWeight: '700', color: '#1e3a8a' },
  gpsSub: { fontSize: 11, color: '#1d4ed8', marginTop: 2 },
  refreshBtn: { backgroundColor: '#fff', padding: 8, borderRadius: 8 },
  radiusRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  chip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  chipActive: { backgroundColor: '#2563eb' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#fff' },
  routeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 11,
    marginBottom: 10,
  },
  routeBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 10, fontSize: 13, color: '#64748b' },
  error: { color: '#dc2626', fontSize: 12, marginBottom: 8 },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 32, paddingHorizontal: 16 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  meta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  distBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  distText: { fontSize: 11, fontWeight: '800', color: '#0369a1' },
  address: { fontSize: 12, color: '#475569', marginTop: 6 },
  brokenTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    backgroundColor: '#fef2f2',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  brokenTagText: { fontSize: 11, fontWeight: '800', color: '#dc2626' },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  overdue: { fontSize: 13, fontWeight: '700', color: '#dc2626' },
  statusTag: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  visitBtn: { backgroundColor: '#2563eb' },
  actionText: { fontSize: 12, fontWeight: '700', color: '#2563eb' },
});
