import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { apiClient } from '../api/client';
import { authApi } from '../api/auth';
import { serverManager } from '../api/serverManager';

export type UserRole = 'TEACHER' | 'STUDENT' | 'ASSISTANT';

export interface StudentProfile {
  id: string;
  studentNumber?: string | null;
}

export interface UserInfo {
  id: string;
  role: UserRole;
  name: string;
  email?: string | null;
  username?: string | null;
  studentProfile?: StudentProfile | null;
}

export interface LoginPayload {
  accessToken: string;
  user: UserInfo;
  expiresIn?: number;
}

export interface AuthContextValue {
  user: UserInfo | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (payload: LoginPayload) => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<string | null>;
  updateUser: (partial: Partial<UserInfo>) => void;
}

// Single source of truth: delegate in-memory access token storage to apiClient
export function getAccessToken(): string | null {
  return apiClient.getAccessToken();
}

export function setAccessToken(token: string | null): void {
  apiClient.setAccessToken(token);
}

export function subscribeAccessToken(callback: (token: string | null) => void): () => void {
  return apiClient.subscribeAccessToken(callback);
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

interface AuthProviderProps {
  children: React.ReactNode;
  apiBaseUrl?: string;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  apiBaseUrl,
}) => {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [accessTokenState, setAccessTokenState] = useState<string | null>(() =>
    apiClient.getAccessToken(),
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const rotationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRotationTimer = useCallback(() => {
    if (rotationTimerRef.current !== null) {
      clearTimeout(rotationTimerRef.current);
      rotationTimerRef.current = null;
    }
  }, []);

  // Optional override of apiBaseUrl if explicitly passed to AuthProvider
  useEffect(() => {
    if (apiBaseUrl) {
      apiClient.setBaseUrl(apiBaseUrl);
    } else {
      serverManager.syncClientBaseUrl();
    }
  }, [apiBaseUrl]);

  const refreshSessionRef = useRef<() => Promise<string | null>>(async () => null);

  const scheduleTokenRotation = useCallback(
    (expiresInSeconds: number) => {
      clearRotationTimer();
      // Rotate 60 seconds before token expires, or after at least 10 seconds
      const leadTimeSeconds = Math.max(10, expiresInSeconds - 60);
      rotationTimerRef.current = setTimeout(() => {
        void refreshSessionRef.current();
      }, leadTimeSeconds * 1000);
    },
    [clearRotationTimer],
  );

  const applyToken = useCallback(
    (token: string | null, expiresIn?: number) => {
      apiClient.setAccessToken(token);
      setAccessTokenState(token);
      if (token && expiresIn) {
        scheduleTokenRotation(expiresIn);
      } else {
        clearRotationTimer();
      }
    },
    [scheduleTokenRotation, clearRotationTimer],
  );

  const refreshSession = useCallback(async (): Promise<string | null> => {
    try {
      const data = await authApi.refresh();
      applyToken(data.accessToken, data.expiresIn ?? 900);

      try {
        const profile = await authApi.me();
        setUser(profile);
      } catch {
        // Keep token if profile fetch transiently fails, unless 401 cleared it
      }

      return data.accessToken;
    } catch {
      applyToken(null);
      setUser(null);
      return null;
    }
  }, [applyToken]);

  refreshSessionRef.current = refreshSession;

  const login = useCallback(
    (payload: LoginPayload) => {
      applyToken(payload.accessToken, payload.expiresIn ?? 900);
      setUser(payload.user);
      if (payload.user.role === 'STUDENT' && !payload.user.studentProfile) {
        void authApi
          .me()
          .then((profile) => {
            setUser(profile);
          })
          .catch(() => {
            // Keep login response user as fallback if /users/me fails transiently
          });
      }
    },
    [applyToken],
  );

  const logout = useCallback(async () => {
    clearRotationTimer();
    try {
      await authApi.logout();
    } catch {
      // Best-effort logout call
    } finally {
      applyToken(null);
      setUser(null);
    }
  }, [applyToken, clearRotationTimer]);

  const updateUser = useCallback((partial: Partial<UserInfo>) => {
    setUser((prev) => (prev ? { ...prev, ...partial } : null));
  }, []);

  // Keep React state synced with apiClient token updates and unauthorized events
  useEffect(() => {
    const unsubscribeToken = apiClient.subscribeAccessToken((token) => {
      setAccessTokenState(token);
      if (!token) {
        clearRotationTimer();
      }
    });

    apiClient.setOnUnauthorized(() => {
      clearRotationTimer();
      setAccessTokenState(null);
      setUser(null);
    });

    return () => {
      unsubscribeToken();
    };
  }, [clearRotationTimer]);

  // Isolate auth state when active server changes via serverManager
  useEffect(() => {
    const unsubscribeServer = serverManager.onActiveServerChange(() => {
      clearRotationTimer();
      setAccessTokenState(null);
      setUser(null);
      setIsLoading(true);
      void (async () => {
        try {
          await refreshSessionRef.current();
        } finally {
          setIsLoading(false);
        }
      })();
    });

    return () => {
      unsubscribeServer();
    };
  }, [clearRotationTimer]);

  // Initialize: attempt silent refresh rotation on app mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await refreshSession();
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      mounted = false;
      clearRotationTimer();
    };
  }, [refreshSession, clearRotationTimer]);

  const value: AuthContextValue = {
    user,
    accessToken: accessTokenState,
    isAuthenticated: Boolean(accessTokenState && user),
    isLoading,
    login,
    logout,
    refreshSession,
    updateUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
