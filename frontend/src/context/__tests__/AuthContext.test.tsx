import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../AuthContext';
import { apiClient } from '../../api/client';
import { authApi } from '../../api/auth';
import { serverManager } from '../../api/serverManager';

const TestConsumer: React.FC = () => {
  const { user, accessToken, isAuthenticated, isLoading, login, logout } = useAuth();
  return (
    <div>
      <div data-testid="loading">{String(isLoading)}</div>
      <div data-testid="authed">{String(isAuthenticated)}</div>
      <div data-testid="token">{accessToken ?? 'none'}</div>
      <div data-testid="user">{user ? `${user.name}:${user.studentProfile?.id ?? 'no-profile'}` : 'none'}</div>
      <button
        type="button"
        onClick={() =>
          login({
            accessToken: 'login-tok',
            expiresIn: 900,
            user: { id: 'u-stu', role: 'STUDENT', name: 'Chen' },
          })
        }
      >
        DoStudentLogin
      </button>
      <button type="button" onClick={() => void logout()}>
        DoLogout
      </button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    localStorage.clear();
    apiClient.clearTokens();
    apiClient.setBaseUrl('/v1');
    vi.restoreAllMocks();
  });

  it('hydrates session via silent refresh + /users/me on mount', async () => {
    vi.spyOn(authApi, 'refresh').mockResolvedValue({ accessToken: 'mount-tok', expiresIn: 900 });
    vi.spyOn(authApi, 'me').mockResolvedValue({
      id: 'u1',
      role: 'TEACHER',
      name: 'Wang',
      email: 'teacher@demo.local',
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authed')).toHaveTextContent('true');
    expect(screen.getByTestId('token')).toHaveTextContent('mount-tok');
    expect(screen.getByTestId('user')).toHaveTextContent('Wang:no-profile');
  });

  it('hydrates studentProfile immediately after student login when omitted by login payload', async () => {
    vi.spyOn(authApi, 'refresh').mockRejectedValue(new Error('no cookie'));
    const meSpy = vi.spyOn(authApi, 'me').mockResolvedValue({
      id: 'u-stu',
      role: 'STUDENT',
      name: 'Chen',
      studentProfile: { id: 'stu-profile-99', studentNumber: 'A01' },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authed')).toHaveTextContent('false');

    await act(async () => {
      screen.getByRole('button', { name: 'DoStudentLogin' }).click();
    });

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent('Chen:stu-profile-99'),
    );
    expect(meSpy).toHaveBeenCalledTimes(1);
    expect(apiClient.getAccessToken()).toBe('login-tok');
  });

  it('clears auth state on logout and isolates state on serverManager switch', async () => {
    const refreshSpy = vi
      .spyOn(authApi, 'refresh')
      .mockResolvedValueOnce({ accessToken: 'tok-1', expiresIn: 900 })
      .mockRejectedValueOnce(new Error('not logged in on server 2'));
    vi.spyOn(authApi, 'me').mockResolvedValue({
      id: 'u-stu',
      role: 'STUDENT',
      name: 'Chen',
      studentProfile: { id: 'stu-1' },
    });
    const logoutSpy = vi.spyOn(authApi, 'logout').mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('authed')).toHaveTextContent('true'));

    // Switching server clears old session and attempts refresh on new server
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('offline')),
    );
    const second = await serverManager.addServer({ url: 'https://other.example.edu', name: 'Other' });
    vi.unstubAllGlobals();

    await act(async () => {
      serverManager.setActiveServer(second.id);
    });

    await waitFor(() => expect(screen.getByTestId('authed')).toHaveTextContent('false'));
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    expect(refreshSpy).toHaveBeenCalledTimes(2);

    // Logout invokes authApi.logout
    await act(async () => {
      screen.getByRole('button', { name: 'DoLogout' }).click();
    });
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });
});
