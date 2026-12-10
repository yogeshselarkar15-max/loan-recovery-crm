import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'rt_agent_token';
const USER_KEY = 'rt_agent_user';
const SERVER_URL_KEY = 'rt_server_url';

// Pre-configured to the live 24x7 Render cloud server (editable in Login -> Server URL Settings)
const DEFAULT_SERVER_URL = 'https://loan-recovery-crm.onrender.com';

export async function getServerUrl() {
  const saved = await AsyncStorage.getItem(SERVER_URL_KEY);
  return (saved || DEFAULT_SERVER_URL).replace(/\/+$/, '');
}

export async function setServerUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  await AsyncStorage.setItem(SERVER_URL_KEY, clean);
  return clean;
}

export async function saveAuth(token, user) {
  await AsyncStorage.setItem(TOKEN_KEY, token);
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function getStoredAuth() {
  const [token, rawUser] = await Promise.all([
    AsyncStorage.getItem(TOKEN_KEY),
    AsyncStorage.getItem(USER_KEY),
  ]);
  return {
    token: token || '',
    user: rawUser ? JSON.parse(rawUser) : null,
  };
}

export async function clearAuth() {
  await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY]);
}

export async function apiFetch(path, options = {}) {
  const [baseUrl, token] = await Promise.all([
    getServerUrl(),
    AsyncStorage.getItem(TOKEN_KEY),
  ]);

  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }

  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function uploadVisit(formData) {
  return apiFetch('/api/visits', {
    method: 'POST',
    body: formData,
  });
}

export function formatCurrency(num) {
  const n = Number(num) || 0;
  return '₹' + n.toLocaleString('en-IN');
}

export function resolveMediaUrl(serverUrl, path) {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${serverUrl}${path}`;
}
