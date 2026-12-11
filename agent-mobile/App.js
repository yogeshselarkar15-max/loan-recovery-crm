import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Platform,
  StatusBar as RNStatusBar,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, clearAuth, getStoredAuth } from './src/services/api';
import { sendLiveLocationPing } from './src/services/location';
import LoginScreen from './src/screens/LoginScreen';
import CasesScreen from './src/screens/CasesScreen';
import NearbyCasesScreen from './src/screens/NearbyCasesScreen';
import AttendanceScreen from './src/screens/AttendanceScreen';
import CaseDetailScreen from './src/screens/CaseDetailScreen';
import VisitFormScreen from './src/screens/VisitFormScreen';
import MyVisitsScreen from './src/screens/MyVisitsScreen';

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState('cases');
  const [selectedCase, setSelectedCase] = useState(null);
  const [visitingCase, setVisitingCase] = useState(null);
  const [onDuty, setOnDuty] = useState(true);
  const [lastPing, setLastPing] = useState('');

  useEffect(() => {
    getStoredAuth().then(({ token, user: savedUser }) => {
      if (token && savedUser) setUser(savedUser);
      setReady(true);
    });
  }, []);

  // Periodic GPS tracking ping every 45 seconds while On Duty
  useEffect(() => {
    if (!user || !onDuty) return;

    let cancelled = false;
    const ping = async () => {
      try {
        await sendLiveLocationPing(true);
        if (!cancelled) {
          setLastPing(new Date().toLocaleTimeString());
        }
      } catch {
        // Ignore transient GPS/network errors during background ping
      }
    };

    ping();
    const interval = setInterval(ping, 45000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user, onDuty]);

  async function toggleDuty() {
    const next = !onDuty;
    setOnDuty(next);
    try {
      await apiFetch('/api/locations/duty', {
        method: 'POST',
        body: { is_on_duty: next },
      });
      if (next) {
        await sendLiveLocationPing(true);
        setLastPing(new Date().toLocaleTimeString());
      }
    } catch (err) {
      Alert.alert('Duty Update', err.message);
    }
  }

  async function handleLogout() {
    await clearAuth();
    setUser(null);
    setSelectedCase(null);
    setVisitingCase(null);
  }

  if (!ready) return null;

  if (!user) {
    return (
      <>
        <StatusBar style="light" />
        <LoginScreen onLogin={setUser} />
      </>
    );
  }

  if (visitingCase) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar style="dark" />
        <VisitFormScreen
          loanCase={visitingCase}
          onCancel={() => setVisitingCase(null)}
          onSuccess={() => {
            setVisitingCase(null);
            setSelectedCase(null);
            setTab('visits');
          }}
        />
      </SafeAreaView>
    );
  }

  if (selectedCase) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar style="dark" />
        <CaseDetailScreen
          loanCase={selectedCase}
          onBack={() => setSelectedCase(null)}
          onStartVisit={(c) => setVisitingCase(c)}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      {/* Top Duty & Agent Bar */}
      <View style={styles.topBar}>
        <View>
          <Text style={styles.agentName}>{user.full_name} ({user.agent_code})</Text>
          <Text style={styles.gpsStatus}>
            {onDuty ? `Live GPS Active ${lastPing ? `· ${lastPing}` : ''}` : 'Off Duty'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity
            style={[styles.dutyBtn, onDuty ? styles.dutyOn : styles.dutyOff]}
            onPress={toggleDuty}
          >
            <Text style={styles.dutyText}>{onDuty ? 'ON DUTY' : 'OFF DUTY'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleLogout} style={{ padding: 4 }}>
            <Ionicons name="log-out-outline" size={22} color="#64748b" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        {tab === 'cases' ? (
          <CasesScreen onOpenCase={setSelectedCase} />
        ) : tab === 'nearby' ? (
          <NearbyCasesScreen onOpenCase={setSelectedCase} />
        ) : tab === 'attendance' ? (
          <AttendanceScreen onDutyChange={(duty) => setOnDuty(Boolean(duty))} />
        ) : (
          <MyVisitsScreen />
        )}
      </View>

      {/* Bottom Tabs */}
      <View style={styles.bottomNav}>
        <TouchableOpacity style={styles.navItem} onPress={() => setTab('cases')}>
          <Ionicons name="briefcase" size={20} color={tab === 'cases' ? '#2563eb' : '#64748b'} />
          <Text style={[styles.navText, tab === 'cases' && styles.navTextActive]}>My Cases</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={() => setTab('nearby')}>
          <Ionicons name="navigate" size={20} color={tab === 'nearby' ? '#2563eb' : '#64748b'} />
          <Text style={[styles.navText, tab === 'nearby' && styles.navTextActive]}>Nearby</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={() => setTab('attendance')}>
          <Ionicons name="person-circle" size={20} color={tab === 'attendance' ? '#2563eb' : '#64748b'} />
          <Text style={[styles.navText, tab === 'attendance' && styles.navTextActive]}>Attendance</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navItem} onPress={() => setTab('visits')}>
          <Ionicons name="camera" size={20} color={tab === 'visits' ? '#2563eb' : '#64748b'} />
          <Text style={[styles.navText, tab === 'visits' && styles.navTextActive]}>My Visits</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#fff',
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight || 28) : 0,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  agentName: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  gpsStatus: { fontSize: 11, color: '#059669', marginTop: 1 },
  dutyBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  dutyOn: { backgroundColor: '#059669' },
  dutyOff: { backgroundColor: '#64748b' },
  dutyText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  bottomNav: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#fff',
    paddingVertical: 8,
  },
  navItem: { flex: 1, alignItems: 'center', gap: 2 },
  navText: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  navTextActive: { color: '#2563eb' },
});
