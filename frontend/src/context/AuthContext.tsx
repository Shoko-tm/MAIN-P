/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, getStoredToken, setStoredToken } from '../api/client';
import type { AuthResponse, User } from '../types/api';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (loginValue: string, password: string) => Promise<User>;
  register: (email: string, username: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  setSession: (auth: AuthResponse) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function hasGoogleAuthCallbackParam(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('auth') === 'google';
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(
    () => Boolean(getStoredToken()) || hasGoogleAuthCallbackParam(),
  );

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    const shouldCheckCookie = hasGoogleAuthCallbackParam();
    if (!token && !shouldCheckCookie) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await api.getMe();
      setUser(me);
    } catch {
      if (token) {
        setStoredToken(null);
      }
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const setSession = useCallback((auth: AuthResponse) => {
    setStoredToken(auth.access_token);
    setUser(auth.user);
  }, []);

  const login = useCallback(
    async (loginValue: string, password: string) => {
      const res = await api.login({ login: loginValue, password });
      setSession(res);
      return res.user;
    },
    [setSession],
  );

  const register = useCallback(
    async (email: string, username: string, password: string) => {
      const res = await api.register({ email, username, password });
      setSession(res);
      return res.user;
    },
    [setSession],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore network error on logout
    } finally {
      setStoredToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, register, logout, refreshMe, setSession }),
    [user, loading, login, register, logout, refreshMe, setSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
