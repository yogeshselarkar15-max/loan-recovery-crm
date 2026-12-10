import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, Image, StyleSheet, RefreshControl } from 'react-native';
import { apiFetch, formatCurrency, getServerUrl, resolveMediaUrl } from '../services/api';

export default function MyVisitsScreen() {
  const [visits, setVisits] = useState([]);
  const [serverUrl, setServerUrl] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [res, url] = await Promise.all([apiFetch('/api/visits'), getServerUrl()]);
      setVisits(res.visits);
      setServerUrl(url);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.container}>
      <FlatList
        data={visits}
        keyExtractor={(item) => String(item.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
        ListEmptyComponent={<Text style={styles.empty}>No visits submitted yet.</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {item.photo_path ? (
                <Image source={{ uri: resolveMediaUrl(serverUrl, item.photo_path) }} style={styles.thumb} />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.borrower_name}</Text>
                <Text style={styles.meta}>{item.loan_account_no} · {item.visit_status}</Text>
                <Text style={styles.time}>{item.visited_at}</Text>
                {item.collected_amount > 0 && (
                  <Text style={styles.collected}>Collected: {formatCurrency(item.collected_amount)}</Text>
                )}
                {item.latitude && item.longitude && (
                  <Text style={styles.gps}>
                    GPS: {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                  </Text>
                )}
              </View>
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9', padding: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  thumb: { width: 72, height: 72, borderRadius: 8 },
  name: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  meta: { fontSize: 12, color: '#2563eb', fontWeight: '600', marginTop: 2 },
  time: { fontSize: 11, color: '#64748b', marginTop: 2 },
  collected: { fontSize: 12, fontWeight: '700', color: '#059669', marginTop: 2 },
  gps: { fontSize: 11, color: '#475569', marginTop: 2 },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 40 },
});
