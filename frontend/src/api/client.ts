import axios from 'axios';

const defaultApiUrl =
  window.location.hostname === 'localhost'
    ? 'http://localhost:5000/api'
    : 'https://sve-filx.onrender.com/api';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || defaultApiUrl,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('shopflow_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      if (!window.location.pathname.includes('/login')) {
        localStorage.removeItem('shopflow_token');
        localStorage.removeItem('shopflow_user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Lightweight in-memory GET cache (15s TTL) so switching between modules is instant,
// automatically invalidated on any write (POST/PUT/PATCH/DELETE).
const getCache = new Map<string, { ts: number; data: any }>();
const CACHE_TTL_MS = 15_000;

const rawGet = api.get.bind(api);
const rawPost = api.post.bind(api);
const rawPut = api.put.bind(api);
const rawPatch = api.patch.bind(api);
const rawDelete = api.delete.bind(api);

(api as any).get = async (url: string, config?: any) => {
  const key = `${url}:${JSON.stringify(config?.params || {})}`;
  const cached = getCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { data: cached.data, status: 200, statusText: 'OK', headers: {}, config: config || {} };
  }
  const res = await rawGet(url, config);
  getCache.set(key, { ts: Date.now(), data: res.data });
  return res;
};

(api as any).post = async (url: string, data?: any, config?: any) => {
  getCache.clear();
  return rawPost(url, data, config);
};

(api as any).put = async (url: string, data?: any, config?: any) => {
  getCache.clear();
  return rawPut(url, data, config);
};

(api as any).patch = async (url: string, data?: any, config?: any) => {
  getCache.clear();
  return rawPatch(url, data, config);
};

(api as any).delete = async (url: string, config?: any) => {
  getCache.clear();
  return rawDelete(url, config);
};

// Keep backend warm in background so queries respond instantly
if (typeof window !== 'undefined') {
  const pingServer = () => {
    fetch(`${import.meta.env.VITE_API_URL || defaultApiUrl}/ping`, { method: 'GET', keepalive: true }).catch(() => {});
  };
  // Ping immediately on load, then every 3 minutes
  pingServer();
  setInterval(pingServer, 3 * 60 * 1000);
}

export default api;

