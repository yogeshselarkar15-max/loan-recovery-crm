import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  StyleSheet,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Linking,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, getServerUrl, resolveMediaUrl } from '../services/api';
import { getCurrentGpsPosition } from '../services/location';

function formatIstTime(val) {
  if (!val) return '—';
  const normalized = String(val).includes('T') ? String(val) : String(val).replace(' ', 'T') + 'Z';
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return String(val);
  return dt.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export default function AttendanceScreen({ onDutyChange }) {
  const [todayRecord, setTodayRecord] = useState(null);
  const [history, setHistory] = useState([]);
  const [serverUrl, setServerUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const [base, todayRes, histRes] = await Promise.all([
        getServerUrl(),
        apiFetch('/api/attendance/today'),
        apiFetch('/api/attendance?limit=14'),
      ]);
      setServerUrl(base);
      setTodayRecord(todayRes.attendance || null);
      setHistory(histRes.attendance || []);
    } catch (err) {
      Alert.alert('Attendance Load Error', err?.message || 'Could not load attendance.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  async function submitSelfiePunch(mode, asset) {
    setSubmitting(true);
    try {
      let gps = null;
      try {
        gps = await getCurrentGpsPosition();
      } catch {
        gps = null;
      }

      const fd = new FormData();
      if (gps) {
        fd.append('latitude', String(gps.latitude));
        fd.append('longitude', String(gps.longitude));
      }
      if (asset) {
        const uri = asset.uri;
        const rawName = uri.split('/').pop() || `selfie-${Date.now()}.jpg`;
        const filename = rawName.includes('.') ? rawName : `${rawName}.jpg`;
        fd.append('photo', {
          uri,
          name: filename,
          type: asset.mimeType || 'image/jpeg',
        });
      }

      const endpoint = mode === 'in' ? '/api/attendance/punch-in' : '/api/attendance/punch-out';
      const res = await apiFetch(endpoint, { method: 'POST', body: fd });
      setTodayRecord(res.attendance || null);
      if (onDutyChange) onDutyChange(mode === 'in');
      Alert.alert(
        mode === 'in' ? 'Punch-In Recorded' : 'Punch-Out Recorded',
        mode === 'in'
          ? 'Your selfie, GPS & shift start time have been saved. Live tracking is ON.'
          : 'Your shift has ended and attendance summary is saved.'
      );
      loadAttendance();
    } catch (err) {
      Alert.alert('Attendance Error', err?.message || 'Could not submit attendance.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePunchIn() {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera Permission Needed', 'Please allow Camera permission for Selfie Attendance.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]);
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        cameraType: ImagePicker.CameraType?.front ?? 'front',
        quality: 0.65,
        exif: false,
      });

      if (!result.canceled && result.assets?.[0]) {
        await submitSelfiePunch('in', result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Selfie Camera Error', err?.message || 'Could not open front camera.');
    }
  }

  function handlePunchOut() {
    Alert.alert('End Today Shift?', 'Choose whether to take a Punch-Out selfie or punch out with GPS.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'GPS Only Punch-Out', onPress: () => submitSelfiePunch('out', null) },
      {
        text: 'Take Selfie & Punch-Out',
        onPress: async () => {
          try {
            const perm = await ImagePicker.requestCameraPermissionsAsync();
            if (!perm.granted) return;
            const res = await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              cameraType: ImagePicker.CameraType?.front ?? 'front',
              quality: 0.65,
              exif: false,
            });
            if (!res.canceled && res.assets?.[0]) {
              await submitSelfiePunch('out', res.assets[0]);
            }
          } catch (err) {
            Alert.alert('Selfie Error', err?.message || 'Could not capture punch-out selfie.');
          }
        },
      },
    ]);
  }

  const todaySummaryRow = history[0]?.work_date === todayRecord?.work_date ? history[0] : null;
  const punchInImg = resolveMediaUrl(serverUrl, todayRecord?.punch_in_photo);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadAttendance} />}
    >
      {/* Today Shift Card */}
      <View style={styles.todayCard}>
        <Text style={styles.sectionLabel}>TODAY'S SHIFT ATTENDANCE</Text>
        {!todayRecord ? (
          <View style={styles.emptyState}>
            <Ionicons name="person-circle-outline" size={54} color="#2563eb" />
            <Text style={styles.statusHeading}>Not Punched In Yet</Text>
            <Text style={styles.statusSub}>
              Take a quick live selfie with GPS to mark attendance and start your field shift.
            </Text>
            <TouchableOpacity
              style={[styles.punchInBtn, submitting && { opacity: 0.6 }]}
              onPress={handlePunchIn}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="camera" size={18} color="#fff" />
                  <Text style={styles.punchBtnText}>Take Selfie & Punch In</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <View style={styles.punchedHeader}>
              {punchInImg ? (
                <Image source={{ uri: punchInImg }} style={styles.selfieThumb} />
              ) : null}
              <View style={{ flex: 1 }}>
                <View style={styles.badgeRow}>
                  <Text style={styles.statusBadge}>
                    {todayRecord.punch_out_at ? 'SHIFT COMPLETED' : 'ON DUTY · PRESENT'}
                  </Text>
                </View>
                <Text style={styles.timeLine}>Punch In: {formatIstTime(todayRecord.punch_in_at)} IST</Text>
                {todayRecord.punch_out_at ? (
                  <Text style={styles.timeLine}>Punch Out: {formatIstTime(todayRecord.punch_out_at)} IST</Text>
                ) : null}
                {todaySummaryRow ? (
                  <Text style={styles.kmLine}>
                    Today Distance: {todaySummaryRow.distance_km ?? 0} km · Visits: {todaySummaryRow.visits_count ?? 0}
                  </Text>
                ) : null}
              </View>
            </View>

            {!todayRecord.punch_out_at ? (
              <TouchableOpacity
                style={[styles.punchOutBtn, submitting && { opacity: 0.6 }]}
                onPress={handlePunchOut}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="log-out" size={18} color="#fff" />
                    <Text style={styles.punchBtnText}>Punch Out (End Shift)</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>

      {/* Recent Attendance History */}
      <Text style={styles.historyTitle}>Recent Attendance & Field KM ({history.length})</Text>
      {history.length === 0 ? (
        <View style={styles.histCard}>
          <Text style={{ color: '#64748b', fontSize: 13 }}>No past attendance records yet.</Text>
        </View>
      ) : (
        history.map((item) => (
          <View key={item.id} style={styles.histCard}>
            <View style={styles.histTop}>
              <Text style={styles.histDate}>{item.work_date}</Text>
              <Text style={styles.histKm}>{item.distance_km ?? 0} km traveled</Text>
            </View>
            <Text style={styles.histTimes}>
              In: {formatIstTime(item.punch_in_at)} · Out: {formatIstTime(item.punch_out_at)} · Visits: {item.visits_count ?? 0}
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9', padding: 12 },
  todayCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
  },
  sectionLabel: { fontSize: 11, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 10 },
  emptyState: { alignItems: 'center', paddingVertical: 8 },
  statusHeading: { fontSize: 17, fontWeight: '800', color: '#0f172a', marginTop: 6 },
  statusSub: { fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 4, marginBottom: 14 },
  punchInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 13,
    paddingHorizontal: 22,
    width: '100%',
  },
  punchOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#dc2626',
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 14,
  },
  punchBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  punchedHeader: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  selfieThumb: { width: 72, height: 72, borderRadius: 10, backgroundColor: '#e2e8f0' },
  badgeRow: { flexDirection: 'row', marginBottom: 4 },
  statusBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: '#15803d',
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  timeLine: { fontSize: 13, fontWeight: '600', color: '#0f172a', marginTop: 2 },
  kmLine: { fontSize: 12, fontWeight: '700', color: '#1d4ed8', marginTop: 4 },
  historyTitle: { fontSize: 13, fontWeight: '800', color: '#334155', marginBottom: 8 },
  histCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 8,
  },
  histTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  histDate: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  histKm: { fontSize: 12, fontWeight: '800', color: '#059669' },
  histTimes: { fontSize: 12, color: '#64748b', marginTop: 4 },
});
