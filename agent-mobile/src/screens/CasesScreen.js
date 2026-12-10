import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Linking,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, formatCurrency } from '../services/api';

const FILTER_TABS = [
  { key: '', label: 'All' },
  { key: 'Assigned', label: 'Assigned' },
  { key: 'PTP', label: 'PTP' },
  { key: 'Collected', label: 'Collected' },
];

export default function CasesScreen({ onOpenCase }) {
  const [cases, setCases] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadCases = useCallback(async () => {
    setRefreshing(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      qs.set('limit', '100');
      const res = await apiFetch(`/api/cases?${qs.toString()}`);
      setCases(res.cases);
    } catch (err) {
      setError(err.message);
    } finally {
      setRefreshing(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  function openMaps(address) {
    const query = encodeURIComponent(address || '');
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`);
  }

  return (
    <View style={styles.container}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color="#64748b" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search borrower, Loan No, phone..."
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={loadCases}
        />
      </View>

      <View style={styles.filterRow}>
        {FILTER_TABS.map((t) => (
          <TouchableOpacity
            key={t.key || 'all'}
            style={[styles.chip, statusFilter === t.key && styles.chipActive]}
            onPress={() => setStatusFilter(t.key)}
          >
            <Text style={[styles.chipText, statusFilter === t.key && styles.chipTextActive]}>
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        data={cases}
        keyExtractor={(item) => String(item.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadCases} />}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            No cases assigned yet. Ask Admin to assign cases to your Agent ID.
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
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{item.status}</Text>
              </View>
            </View>

            <Text style={styles.address} numberOfLines={2}>
              {item.address}, {item.city} {item.pincode}
            </Text>

            <View style={styles.amountRow}>
              <Text style={styles.overdue}>Overdue: {formatCurrency(item.overdue_amount)}</Text>
              <Text style={styles.collected}>Paid: {formatCurrency(item.total_collected)}</Text>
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
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => openMaps(`${item.address} ${item.city} ${item.pincode}`)}
              >
                <Ionicons name="navigate" size={15} color="#059669" />
                <Text style={[styles.actionText, { color: '#059669' }]}>Navigate</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.visitBtn]}
                onPress={() => onOpenCase(item)}
              >
                <Ionicons name="camera" size={15} color="#fff" />
                <Text style={[styles.actionText, { color: '#fff' }]}>Visit / CRM</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9', padding: 12 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 10, paddingLeft: 8, fontSize: 14 },
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  chipActive: { backgroundColor: '#2563eb' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  chipTextActive: { color: '#fff' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  name: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  meta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  badge: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  address: { fontSize: 13, color: '#475569', marginTop: 8 },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  overdue: { fontSize: 14, fontWeight: '700', color: '#dc2626' },
  collected: { fontSize: 13, fontWeight: '700', color: '#059669' },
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
  empty: { textAlign: 'center', color: '#64748b', marginTop: 40, paddingHorizontal: 20 },
  error: { color: '#dc2626', marginBottom: 10, fontSize: 13 },
});
