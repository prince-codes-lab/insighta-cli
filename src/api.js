const axios = require('axios');
const creds = require('./credentials');

const BASE_URL = process.env.INSIGHTA_API_URL || 'https://hng14task2.pxxl.click';

const client = axios.create({ baseURL: BASE_URL });

// ── Request interceptor — attach auth headers ─────────────────────────────────
client.interceptors.request.use((config) => {
  const stored = creds.load();
  if (stored?.access_token) {
    config.headers['Authorization']  = `Bearer ${stored.access_token}`;
    config.headers['X-API-Version']  = '1';
  }
  return config;
});

// ── Response interceptor — auto-refresh on 401 ───────────────────────────────
client.interceptors.response.use(
  res => res,
  async (err) => {
    const original = err.config;

    // If 401 and we haven't already retried, attempt a token refresh
    if (err.response?.status === 401 && !original._retried) {
      original._retried = true;
      const stored = creds.load();

      if (stored?.refresh_token) {
        try {
          const { data } = await axios.post(`${BASE_URL}/auth/refresh`, {
            refresh_token: stored.refresh_token,
          });

          // Save new tokens
          creds.save({ ...stored, ...data });

          // Retry the original request with the new access token
          original.headers['Authorization'] = `Bearer ${data.access_token}`;
          return client(original);
        } catch {
          // Refresh failed — credentials are no longer valid
          creds.clear();
          console.error('\n⚠️  Session expired. Please run: insighta login\n');
          process.exit(1);
        }
      }
    }

    return Promise.reject(err);
  }
);

module.exports = client;
