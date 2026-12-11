import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { uploadVisit } from '../services/api';
import { getCurrentGpsPosition } from '../services/location';

const DISPOSITIONS = ['PTP', 'Collected', 'Door Locked', 'Shifted', 'Not Traceable', 'Refused', 'Visited'];
const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque'];

export default function VisitFormScreen({ loanCase, onCancel, onSuccess }) {
  const [photo, setPhoto] = useState(null);
  const [captureSource, setCaptureSource] = useState('camera');
  const [gps, setGps] = useState(null);
  const [gpsLoading, setGpsLoading] = useState(true);
  const [visitStatus, setVisitStatus] = useState('PTP');
  const [collectedAmount, setCollectedAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [ptpDate, setPtpDate] = useState('');
  const [ptpAmount, setPtpAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function lockGps() {
    setGpsLoading(true);
    try {
      const coords = await getCurrentGpsPosition();
      setGps(coords);
    } catch (err) {
      Alert.alert('GPS Notice', err?.message || 'Unable to lock GPS right now. You can still retry GPS or submit.');
    } finally {
      setGpsLoading(false);
    }
  }

  // Recover camera photo if Android temporarily killed the activity while Camera was open
  useEffect(() => {
    lockGps();
    ImagePicker.getPendingResultAsync()
      .then((pending) => {
        if (pending && !pending.canceled && pending.assets?.[0]) {
          setPhoto(pending.assets[0]);
          setCaptureSource('camera');
        }
      })
      .catch(() => {});
  }, []);

  async function takeCameraPhoto() {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Camera Permission Needed',
          'Please allow Camera permission in App Settings to take visit photos.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings() },
          ]
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.65,
        exif: false,
      });

      if (!result.canceled && result.assets?.[0]) {
        setPhoto(result.assets[0]);
        setCaptureSource('camera');
        lockGps();
      }
    } catch (err) {
      Alert.alert('Camera Error', err?.message || 'Could not open camera. Try Choose from Gallery.');
    }
  }

  async function pickFromGallery() {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Gallery Permission Needed', 'Please allow photo library access.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.65,
      });

      if (!result.canceled && result.assets?.[0]) {
        setPhoto(result.assets[0]);
        setCaptureSource('gallery');
      }
    } catch (err) {
      Alert.alert('Gallery Error', err?.message || 'Could not select photo.');
    }
  }

  async function handleSubmit() {
    if (!photo) {
      Alert.alert('Photo Required', 'Please capture a visit photo before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('case_id', String(loanCase.id));
      fd.append('visit_status', visitStatus);
      fd.append('capture_source', captureSource);
      if (gps) {
        fd.append('latitude', String(gps.latitude));
        fd.append('longitude', String(gps.longitude));
        if (gps.accuracy != null) fd.append('accuracy', String(gps.accuracy));
      }
      if (collectedAmount) {
        fd.append('collected_amount', collectedAmount);
        fd.append('payment_mode', paymentMode);
      }
      if (ptpDate) fd.append('ptp_date', ptpDate);
      if (ptpAmount) fd.append('ptp_amount', ptpAmount);
      fd.append('remarks', remarks);

      const uri = photo.uri;
      const rawName = uri.split('/').pop() || `visit-${Date.now()}.jpg`;
      const filename = rawName.includes('.') ? rawName : `${rawName}.jpg`;
      fd.append('photo', {
        uri,
        name: filename,
        type: photo.mimeType || 'image/jpeg',
      });

      await uploadVisit(fd);
      Alert.alert('Success', 'Field visit with photo & GPS saved!');
      onSuccess();
    } catch (err) {
      Alert.alert('Submit Failed', err?.message || 'Could not upload visit. Check internet connection.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onCancel}>
          <Ionicons name="close" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Log Field Visit</Text>
          <Text style={styles.sub}>{loanCase.borrower_name} ({loanCase.loan_account_no})</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
        {/* GPS Status Card */}
        <View style={styles.gpsCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.gpsTitle}>Live GPS Verification</Text>
            {gpsLoading ? (
              <Text style={styles.gpsSub}>Locking satellite coordinates...</Text>
            ) : gps ? (
              <Text style={styles.gpsSub}>
                Lat: {gps.latitude.toFixed(5)} · Lng: {gps.longitude.toFixed(5)} (±{Math.round(gps.accuracy || 0)}m)
              </Text>
            ) : (
              <Text style={[styles.gpsSub, { color: '#dc2626' }]}>GPS unavailable (tap locate icon to retry)</Text>
            )}
          </View>
          <TouchableOpacity style={styles.refreshGps} onPress={lockGps}>
            <Ionicons name="locate" size={18} color="#2563eb" />
          </TouchableOpacity>
        </View>

        {/* Camera Capture */}
        <TouchableOpacity style={styles.cameraBox} onPress={takeCameraPhoto}>
          {photo ? (
            <View style={{ width: '100%', height: '100%' }}>
              <Image source={{ uri: photo.uri }} style={styles.previewImg} />
              <View style={styles.watermarkOverlay}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={styles.watermarkBadge}>
                    {captureSource === 'camera' ? 'LIVE CAMERA VERIFIED' : 'GALLERY UPLOAD'}
                  </Text>
                  <Text style={styles.watermarkText}>
                    {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST
                  </Text>
                </View>
                <Text style={styles.watermarkText} numberOfLines={1}>
                  {loanCase.loan_account_no} · {gps ? `${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}` : 'GPS pending'}
                </Text>
              </View>
            </View>
          ) : (
            <View style={{ alignItems: 'center' }}>
              <Ionicons name="camera" size={38} color="#2563eb" />
              <Text style={styles.cameraText}>Tap to Capture Live Visit Photo *</Text>
              <Text style={styles.cameraHint}>Timestamp & GPS coordinates will be attached</Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={styles.photoBtnRow}>
          <TouchableOpacity style={styles.photoAltBtn} onPress={takeCameraPhoto}>
            <Ionicons name="camera-outline" size={16} color="#2563eb" />
            <Text style={styles.photoAltText}>{photo ? 'Retake Camera Photo' : 'Open Camera'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.photoAltBtn} onPress={pickFromGallery}>
            <Ionicons name="images-outline" size={16} color="#475569" />
            <Text style={[styles.photoAltText, { color: '#475569' }]}>Choose from Gallery</Text>
          </TouchableOpacity>
        </View>

        {/* Disposition Chips */}
        <Text style={styles.label}>Visit Outcome / Disposition</Text>
        <View style={styles.chipsWrap}>
          {DISPOSITIONS.map((d) => (
            <TouchableOpacity
              key={d}
              style={[styles.chip, visitStatus === d && styles.chipActive]}
              onPress={() => setVisitStatus(d)}
            >
              <Text style={[styles.chipText, visitStatus === d && styles.chipTextActive]}>{d}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {visitStatus === 'Collected' && (
          <View style={styles.card}>
            <Text style={styles.label}>Collected Amount (₹)</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder="e.g., 12500"
              value={collectedAmount}
              onChangeText={setCollectedAmount}
            />
            <Text style={styles.label}>Payment Mode</Text>
            <View style={styles.chipsWrap}>
              {PAYMENT_MODES.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.chip, paymentMode === m && styles.chipActive]}
                  onPress={() => setPaymentMode(m)}
                >
                  <Text style={[styles.chipText, paymentMode === m && styles.chipTextActive]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {visitStatus === 'PTP' && (
          <View style={styles.card}>
            <Text style={styles.label}>Promise to Pay (PTP) Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g., 2026-12-15"
              value={ptpDate}
              onChangeText={setPtpDate}
            />
            <Text style={styles.label}>Promised Amount (₹)</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder="e.g., 15000"
              value={ptpAmount}
              onChangeText={setPtpAmount}
            />
          </View>
        )}

        <Text style={styles.label}>Visit Remarks</Text>
        <TextInput
          style={[styles.input, { height: 86, textAlignVertical: 'top' }]}
          multiline
          placeholder="Enter borrower response, landmark, or next step..."
          value={remarks}
          onChangeText={setRemarks}
        />

        <TouchableOpacity
          style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
          onPress={handleSubmit}
          disabled={submitting}
        >
          {submitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.submitText}>Submit Visit Proof</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  title: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b' },
  gpsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  gpsTitle: { fontSize: 13, fontWeight: '700', color: '#1d4ed8' },
  gpsSub: { fontSize: 12, color: '#1e40af', marginTop: 2 },
  refreshGps: { padding: 8, backgroundColor: '#fff', borderRadius: 8 },
  cameraBox: {
    height: 190,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#93c5fd',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    overflow: 'hidden',
  },
  previewImg: { width: '100%', height: '100%' },
  watermarkOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  watermarkBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#4ade80',
  },
  watermarkText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#f8fafc',
    marginTop: 1,
  },
  cameraText: { fontSize: 14, fontWeight: '700', color: '#2563eb', marginTop: 8 },
  cameraHint: { fontSize: 11, color: '#64748b', marginTop: 2 },
  photoBtnRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  photoAltBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingVertical: 9,
  },
  photoAltText: { fontSize: 12, fontWeight: '700', color: '#2563eb' },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6, marginTop: 4 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#e2e8f0' },
  chipActive: { backgroundColor: '#2563eb' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#fff' },
  card: { backgroundColor: '#fff', padding: 12, borderRadius: 10, marginBottom: 12 },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 12,
  },
  submitBtn: {
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 6,
  },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
