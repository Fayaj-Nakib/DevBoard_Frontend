'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import api from '@/lib/api';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

interface User {
  id: string;
  name: string;
  email: string;
  /** null until the address is verified (creating workspaces and importing need it). */
  email_verified_at?: string | null;
  two_factor_enabled?: boolean;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  terms: boolean;
  /** Bot traps: a hidden field people leave empty, and how long the form was open. */
  website?: string;
  formElapsedMs?: number;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  /** Finish sign-in with a token the caller already obtained (no second /auth/login call). */
  completeLogin: (token: string, user: User) => void;
  register: (input: RegisterInput) => Promise<void>;
  /** Re-read the signed-in user (e.g. after verifying the email in another tab). */
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    async function init() {
      const savedToken = localStorage.getItem('token');
      if (!savedToken) {
        setLoading(false);
        return;
      }
      try {
        const r = await api.get('/auth/me');
        setToken(savedToken);
        setUser(r.data);
      } catch {
        localStorage.removeItem('token');
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  const completeLogin = (newToken: string, newUser: User) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    setUser(newUser);
    router.push('/workspaces');
  };

  const login = async (email: string, password: string) => {
    const { data } = await api.post('/auth/login', { email, password });
    completeLogin(data.token, data.user);
  };

  const register = async ({ name, email, password, terms, website, formElapsedMs }: RegisterInput) => {
    const { data } = await api.post('/auth/register', {
      name,
      email,
      password,
      password_confirmation: password,
      terms,
      website: website ?? '',
      form_elapsed_ms: formElapsedMs,
    });
    localStorage.setItem('token', data.token);
    setToken(data.token);
    setUser(data.user);
    router.push('/workspaces');
  };

  const refreshUser = async () => {
    if (!localStorage.getItem('token')) return;
    try {
      const r = await api.get('/auth/me');
      setUser(r.data);
    } catch { /* keep the current state */ }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Server-side logout failed — still clear local auth state
    }
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    toast.success("You've been signed out");
    router.push('/login');
  };

  return (
    <AuthContext.Provider value={{ user, token, login, completeLogin, register, refreshUser, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
};