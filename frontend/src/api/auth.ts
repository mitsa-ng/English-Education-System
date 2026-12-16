import { apiClient } from './client';
import type {
  AuthTokens,
  LoginRequest,
  RegisterStudentRequest,
  RegisterTeacherRequest,
  UserInfo,
} from '../types/api';

/**
 * Authentication and User Service
 */
export const authApi = {
  /**
   * Log in teacher, student, or assistant.
   */
  async login(data: LoginRequest): Promise<AuthTokens> {
    const tokens = await apiClient.post<AuthTokens>('/auth/login', data, {
      skipAuth: true,
      skipRefreshOn401: true,
    });
    if (tokens.accessToken) {
      apiClient.setAccessToken(tokens.accessToken);
    }
    return tokens;
  },

  /**
   * Register a new teacher account.
   */
  async register(data: RegisterTeacherRequest): Promise<AuthTokens> {
    const tokens = await apiClient.post<AuthTokens>('/auth/register', data, {
      skipAuth: true,
      skipRefreshOn401: true,
    });
    if (tokens.accessToken) {
      apiClient.setAccessToken(tokens.accessToken);
    }
    return tokens;
  },

  /**
   * Register a new student account using class invite code.
   */
  async registerStudent(data: RegisterStudentRequest): Promise<AuthTokens> {
    const tokens = await apiClient.post<AuthTokens>('/auth/register/student', data, {
      skipAuth: true,
      skipRefreshOn401: true,
    });
    if (tokens.accessToken) {
      apiClient.setAccessToken(tokens.accessToken);
    }
    return tokens;
  },

  /**
   * Rotate refresh token and fetch new access token.
   */
  async refresh(): Promise<AuthTokens> {
    return apiClient.refreshSessionToken();
  },

  /**
   * Log out currently authenticated session.
   */
  async logout(): Promise<void> {
    try {
      await apiClient.post<void>('/auth/logout', undefined, {
        skipRefreshOn401: true,
        keepalive: true,
      });
    } finally {
      apiClient.clearTokens();
    }
  },

  /**
   * Get current authenticated user profile.
   */
  async me(): Promise<UserInfo> {
    return apiClient.get<UserInfo>('/users/me');
  },
};
