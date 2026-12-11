import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';
import { disconnectSocket, refreshSocketAuth } from '../services/socket';
import { AuthUser, UserRole } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: { name: string; email: string; password: string; department?: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('draincast_token'));
  const [user, setUser] = useState<AuthUser | null>(() => {
    const raw = localStorage.getItem('draincast_user');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState<boolean>(Boolean(token));

  const clearSession = useCallback(() => {
    localStorage.removeItem('draincast_token');
    localStorage.removeItem('draincast_user');
    setToken(null);
    setUser(null);
    disconnectSocket();
  }, []);

  const refreshUser = useCallback(async () => {
    const storedToken = localStorage.getItem('draincast_token');
    if (!storedToken) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/auth/me');
      const profile = res.data.data as AuthUser;
      setUser(profile);
      localStorage.setItem('draincast_user', JSON.stringify(profile));
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        clearSession();
      }
    } finally {
      setLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onUnauthorized = () => clearSession();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'draincast_token' && !e.newValue) {
        clearSession();
      }
    };
    window.addEventListener('draincast:unauthorized', onUnauthorized);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('draincast:unauthorized', onUnauthorized);
      window.removeEventListener('storage', onStorage);
    };
  }, [clearSession]);

  const login = async (email: string, password: string) => {
    const res = await api.post('/auth/login', { email, password });
    const { token: newToken, user: newUser } = res.data.data;
    localStorage.setItem('draincast_token', newToken);
    localStorage.setItem('draincast_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
    refreshSocketAuth();
  };

  const register = async (payload: { name: string; email: string; password: string; department?: string }) => {
    const res = await api.post('/auth/register', payload);
    const { token: newToken, user: newUser } = res.data.data;
    localStorage.setItem('draincast_token', newToken);
    localStorage.setItem('draincast_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
    refreshSocketAuth();
  };

  const logout = async () => {
    try {
      if (token) await api.post('/auth/logout');
    } catch {
      // Proceed with local token cleanup regardless
    }
    clearSession();
  };

  const hasRole = (...roles: UserRole[]) => Boolean(user && roles.includes(user.role));

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, refreshUser, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
