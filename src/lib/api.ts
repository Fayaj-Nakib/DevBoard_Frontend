import axios from 'axios';
import { localDateString } from '@/lib/utils';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    // Overdue / due-today are computed server-side against the user's own calendar date.
    config.headers['X-Local-Date'] = localDateString();
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    // An expired/revoked session goes back to the login page. A 401 from the sign-in
    // endpoints themselves is a wrong password: let the form show the error instead
    // of reloading the page (which swallowed the message).
    const url = (err.config?.url as string | undefined) ?? '';
    const isAuthAttempt = /\/auth\/(login|register|two-factor-challenge)$/.test(url);
    if (err.response?.status === 401 && !isAuthAttempt) {
      localStorage.removeItem('token');
      // Public pages (email links, legal) work signed out: drop the stale token, stay put.
      const publicPage = /^\/(login|register|forgot-password|reset-password|verify-email|terms|privacy)(\/|$)/
        .test(window.location.pathname);
      if (!publicPage) window.location.href = '/login';
    }
    if (err.response?.status === 403 && err.response?.data?.message === '2fa_required') {
      const match = (err.config?.url as string | undefined)?.match(/\/workspaces\/([^/?]+)/);
      if (match) {
        window.location.href = `/workspaces/${match[1]}/settings?tab=security`;
      }
    }
    return Promise.reject(err);
  }
);

export default api;