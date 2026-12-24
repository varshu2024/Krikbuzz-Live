const TOKEN_KEY = 'krikbuzz_token';
const SNAPSHOT_PREFIX = 'krikbuzz_snapshot_';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function saveCachedSnapshot(matchId, data) {
  try {
    localStorage.setItem(
      `${SNAPSHOT_PREFIX}${matchId}`,
      JSON.stringify({ data, savedAt: new Date().toISOString() })
    );
  } catch {
    // ignore quota errors
  }
}

export function getCachedSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const activeToken = token ?? getStoredToken();
  if (activeToken) headers.Authorization = `Bearer ${activeToken}`;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  health: () => apiRequest('/api/health'),
  signup: (payload) => apiRequest('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => apiRequest('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => apiRequest('/api/auth/me', { token }),
  listMatches: () => apiRequest('/api/matches'),
  getMatch: async (matchId) => {
    try {
      const data = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}`);
      if (data?.match) {
        saveCachedSnapshot(matchId, data);
      }
      return { ...data, _offlineCachedAt: null };
    } catch (err) {
      const cached = getCachedSnapshot(matchId);
      if (cached?.data) {
        return { ...cached.data, _offlineCachedAt: cached.savedAt };
      }
      throw err;
    }
  },
  getBallsSince: (matchId, since = 0) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${encodeURIComponent(since)}`),
  simulate: (matchId, payload = { action: 'ball' }) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, { method: 'POST', body: payload }),
  predict: (matchId, payload) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, { method: 'POST', body: payload }),
  myPredictions: (matchId) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`),
  leaderboard: (matchId) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
  chatHistory: (matchId, limit = 50) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`),
  sendChat: (matchId, text) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, { method: 'POST', body: { text } }),
  askMatch: (matchId, question) =>
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, { method: 'POST', body: { question } }),
  getVapidKey: () => apiRequest('/api/push/vapid-public-key'),
  subscribePush: (matchId, subscription) =>
    apiRequest('/api/push/subscribe', { method: 'POST', body: { matchId, subscription } }),
  unsubscribePush: (endpoint) =>
    apiRequest('/api/push/unsubscribe', { method: 'POST', body: { endpoint } }),
};
