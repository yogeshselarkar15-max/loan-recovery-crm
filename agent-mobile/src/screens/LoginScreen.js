import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, getServerUrl, saveAuth, setServerUrl } from '../services/api';

export default function LoginScreen({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [serverUrl, setServerUrlInput] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getServerUrl().then(setServerUrlInput);
  }, []);

  async function handleLogin() {
    setError('');
    if (!username.trim() || !password) {
      setError('Enter Agent ID / Username and Password');
      return;
    }
    setLoading(true);
    try {
      if (serverUrl.trim()) {
        await setServerUrl(serverUrl.trim());
      }
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { username: username.trim(), password },
      });
      await saveAuth(data.token, data.user);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.logoWrap}>
            <Ionicons name="shield-checkmark" size={34} color="#fff" />
          </View>
          <Text style={styles.title}>RecoverTrack Agent</Text>
          <Text style={styles.subtitle}>Field Loan Recovery & Visit Tracking App</Text>

          {error ? <Text style={styles.errorBox}>{error}</Text> : null}

          <Text style={styles.label}>Agent ID or Username</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g., AG001 or vikram"
            autoCapitalize="none"
            value={username}
            onChangeText={setUsername}
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter password given by Admin"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />

          <TouchableOpacity
            style={styles.serverToggle}
            onPress={() => setShowServer((v) => !v)}
          >
            <Ionicons name="globe-outline" size={16} color="#2563eb" />
            <Text style={styles.serverToggleText}>
              {showServer ? 'Hide Server URL Settings' : 'Server URL Settings (Internet / LAN)'}
            </Text>
          </TouchableOpacity>

          {showServer && (
            <View style={{ marginBottom: 14 }}>
              <Text style={styles.label}>Backend Server URL</Text>
              <TextInput
                style={styles.input}
                placeholder="https://your-domain.com or http://192.168.1.10:5000"
                autoCapitalize="none"
                value={serverUrl}
                onChangeText={setServerUrlInput}
              />
              <Text style={styles.hint}>
                Use your cloud HTTPS URL to access from anywhere on the internet.
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.btn, loading && { opacity: 0.6 }]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnText}>Sign In to Field App</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
  },
  logoWrap: {
    width: 60,
    height: 60,
    borderRadius: 14,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 22, fontWeight: '700', textAlign: 'center', color: '#0f172a' },
  subtitle: { fontSize: 13, textAlign: 'center', color: '#64748b', marginBottom: 20 },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    marginBottom: 14,
    backgroundColor: '#f8fafc',
  },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  serverToggleText: { fontSize: 13, color: '#2563eb', fontWeight: '600' },
  hint: { fontSize: 11, color: '#64748b', marginTop: -8 },
  btn: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  errorBox: {
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    padding: 10,
    borderRadius: 8,
    fontSize: 13,
    marginBottom: 12,
  },
});
