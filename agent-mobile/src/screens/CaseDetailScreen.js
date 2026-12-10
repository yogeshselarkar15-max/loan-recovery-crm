import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Linking,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, formatCurrency, getServerUrl, resolveMediaUrl } from '../services/api';

export default function CaseDetailScreen({ loanCase, onBack, onStartVisit }) {
  const [detail, setDetail] = useState(null);
  const [serverUrl, setServerUrl] = useState('');
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  async function loadDetail() {
    const [res, url] = await Promise.all([
      apiFetch(`/api/cases/${loanCase.id}`),
      getServerUrl(),
    ]);
    setDetail(res);
    setServerUrl(url);
  }

  useEffect(() => {
    loadDetail();
  }, [loanCase.id]);

  async function addNote() {
    if (!note.trim()) return;
    setSavingNote(true);
    try {
      await apiFetch(`/api/cases/${loanCase.id}/activities`, {
        method: 'POST',
        body: { activity_type: 'call', summary: note.trim() },
      });
      setNote('');
      await loadDetail();
    } finally {
      setSavingNote(false);
    }
  }

  const c = detail?.case || loanCase;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#0f172a" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{c.borrower_name}</Text>
          <Text style={styles.sub}>{c.loan_account_no} · {c.bank_nbfc}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 90 }}>
        <View style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.label}>Bucket / DPD</Text>
            <Text style={styles.val}>{c.bucket_dpd} ({c.dpd_days} days)</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Overdue Amount</Text>
            <Text style={[styles.val, { color: '#dc2626' }]}>{formatCurrency(c.overdue_amount)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>EMI / Total POS</Text>
            <Text style={styles.val}>{formatCurrency(c.emi_amount)} / {formatCurrency(c.total_outstanding)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Collected So Far</Text>
            <Text style={[styles.val, { color: '#059669' }]}>{formatCurrency(c.total_collected)}</Text>
          </View>
          <Text style={styles.address}>
            {c.address}, {c.city} {c.pincode} ({c.area_zone})
          </Text>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            {c.phone ? (
              <TouchableOpacity
                style={styles.quickBtn}
                onPress={() => Linking.openURL(`tel:${c.phone}`)}
              >
                <Ionicons name="call" size={16} color="#2563eb" />
                <Text style={styles.quickBtnText}>{c.phone}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.quickBtn}
              onPress={() =>
                Linking.openURL(
                  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${c.address} ${c.city} ${c.pincode}`)}`
                )
              }
            >
              <Ionicons name="map" size={16} color="#059669" />
              <Text style={[styles.quickBtnText, { color: '#059669' }]}>Open Map</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Quick CRM Call / Note</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={styles.noteInput}
              placeholder="Called borrower, spoke to..."
              value={note}
              onChangeText={setNote}
            />
            <TouchableOpacity style={styles.saveNoteBtn} onPress={addNote} disabled={savingNote}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.sectionHeader}>
          Visit Proofs ({detail?.visits?.length || 0})
        </Text>
        {(detail?.visits || []).map((v) => (
          <View key={v.id} style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: '#2563eb' }}>{v.visit_status}</Text>
              <Text style={{ fontSize: 11, color: '#64748b' }}>{v.visited_at}</Text>
            </View>
            {v.collected_amount > 0 && (
              <Text style={{ color: '#059669', fontWeight: '700', marginTop: 4 }}>
                Collected: {formatCurrency(v.collected_amount)}
              </Text>
            )}
            {v.remarks ? <Text style={{ marginTop: 4, color: '#334155' }}>{v.remarks}</Text> : null}
            {v.photo_path ? (
              <Image
                source={{ uri: resolveMediaUrl(serverUrl, v.photo_path) }}
                style={styles.visitPhoto}
              />
            ) : null}
          </View>
        ))}

        <Text style={styles.sectionHeader}>CRM Timeline</Text>
        {(detail?.activities || []).map((a) => (
          <View key={a.id} style={styles.activityItem}>
            <Text style={{ fontWeight: '600', fontSize: 13 }}>{a.summary}</Text>
            <Text style={{ fontSize: 11, color: '#64748b' }}>
              {a.user_name || 'System'} · {a.created_at}
            </Text>
          </View>
        ))}
      </ScrollView>

      <TouchableOpacity style={styles.fab} onPress={() => onStartVisit(c)}>
        <Ionicons name="camera" size={20} color="#fff" />
        <Text style={styles.fabText}>Log Field Visit (Photo + GPS)</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backBtn: { padding: 4 },
  title: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  label: { fontSize: 13, color: '#64748b' },
  val: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  address: { fontSize: 13, color: '#334155', marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  quickBtnText: { fontSize: 13, fontWeight: '700', color: '#2563eb' },
  sectionTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  sectionHeader: { fontSize: 14, fontWeight: '700', color: '#334155', marginBottom: 8, marginTop: 4 },
  noteInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#f8fafc',
  },
  saveNoteBtn: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 8,
  },
  visitPhoto: { width: '100%', height: 180, borderRadius: 8, marginTop: 8 },
  activityItem: {
    backgroundColor: '#fff',
    padding: 10,
    borderRadius: 8,
    marginBottom: 6,
    borderLeftWidth: 3,
    borderLeftColor: '#2563eb',
  },
  fab: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    elevation: 4,
  },
  fabText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
