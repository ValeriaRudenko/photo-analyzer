import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import type { User } from '../types';
import { checkToken, login as loginRequest, logout as logoutRequest, register as registerRequest } from '../lib/api';
import { clearToken, getStoredToken, saveToken, setUnauthorizedHandler } from '../lib/httpClient';
import { useToast } from './ToastContext';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();

  const handleUnauthorized = useCallback(() => {
    clearToken();
    setToken(null);
    setUser(null);
    if (location.pathname !== '/login') {
      showToast('Session expired, please log in again.', 'error');
      navigate('/login');
    }
  }, [location.pathname, navigate, showToast]);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
  }, [handleUnauthorized]);

  const refreshUser = useCallback(async () => {
    if (!getStoredToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const profile = await checkToken();
      setUser(profile);
    } catch (error) {
      handleUnauthorized();
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      const { token: receivedToken, user: receivedUser } = await loginRequest({ email, password });
      saveToken(receivedToken);
      setToken(receivedToken);
      setUser(receivedUser ?? { email });
      setLoading(false);
      showToast('Welcome back! ✨', 'success');
    },
    [showToast]
  );

  const register = useCallback(
    async (email: string, password: string) => {
      await registerRequest({ email, password });
      showToast('Account created successfully! You can now log in.', 'success');
    },
    [showToast]
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } catch (error) {
      // ignore network errors during logout
    }
    clearToken();
    setToken(null);
    setUser(null);
    showToast('You have been logged out.', 'info');
    navigate('/login');
  }, [navigate, showToast]);

  const value = useMemo(
    () => ({ user, token, loading, login, register, logout, refreshUser }),
    [login, logout, refreshUser, register, token, user, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
