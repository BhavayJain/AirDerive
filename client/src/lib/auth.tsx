import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { api, setUnauthorizedHandler } from './api';
import type { ServerConfig, User } from './types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  config: ServerConfig | null;
  setUser: (user: User | null) => void;
  refresh: () => Promise<User | null>;
  refreshConfig: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<ServerConfig | null>(null);

  const setUser = useCallback((next: User | null) => setUserState(next), []);

  const refreshConfig = useCallback(async () => {
    const cfg = await api.config().catch(() => null);
    if (cfg) setConfig(cfg);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await api.me();
      setUserState(result.user);
      return result.user;
    } catch {
      setUserState(null);
      return null;
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setUserState(null));
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await Promise.all([refresh(), refreshConfig()]);
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh, refreshConfig]);

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setUserState(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, config, setUser, refresh, refreshConfig, logout }),
    [user, loading, config, setUser, refresh, refreshConfig, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
