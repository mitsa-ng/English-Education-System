import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { matchRoutes, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResponsiveLayout } from '../ResponsiveLayout';
import { router } from '../../router';
import { RouteGuard } from '../../components/auth/RouteGuard';
import { notificationsApi } from '../../api/notifications';
import type { AuthContextValue } from '../../context/AuthContext';

const mockUseAuth = vi.fn<() => AuthContextValue>();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

function makeAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: { id: 't1', role: 'TEACHER', name: '王小明老師', email: 'teacher@demo.local' },
    accessToken: 'tok',
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    refreshSession: vi.fn().mockResolvedValue('tok'),
    updateUser: vi.fn(),
    ...overrides,
  };
}

describe('ResponsiveLayout & RouteGuard', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    vi.restoreAllMocks();
    vi.spyOn(notificationsApi, 'list').mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 1, total: 0, totalPages: 0 },
    });
  });

  it('renders all 6 Teacher navigation routes and toggles Dark Mode', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue(makeAuth());

    render(
      <MemoryRouter initialEntries={['/teacher']}>
        <ResponsiveLayout>
          <div>Teacher Content</div>
        </ResponsiveLayout>
      </MemoryRouter>,
    );

    expect(screen.getByText('Teacher Content')).toBeInTheDocument();
    const expectedPaths = [
      '/teacher',
      '/teacher/classes',
      '/teacher/assignments',
      '/teacher/exams',
      '/teacher/grading',
      '/teacher/gradebook',
      '/teacher/announcements',
      '/teacher/ai-settings',
      '/teacher/chat',
    ];
    for (const path of expectedPaths) {
      expect(document.querySelector(`a[href="${path}"]`)).toBeTruthy();
    }

    const themeBtn = screen.getByRole('button', { name: '切換為深色模式' });
    await user.click(themeBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('eet_theme')).toBe('dark');
  });

  it('shows AI 助教 to teachers only, and keeps it out of the mobile bottom bar', () => {
    const renderAs = (role: 'TEACHER' | 'ASSISTANT') => {
      mockUseAuth.mockReturnValue(makeAuth({ user: { id: 'u', role, name: 'x', email: 'x@demo.local' } }));
      return render(
        <MemoryRouter initialEntries={['/teacher']}>
          <ResponsiveLayout>
            <div />
          </ResponsiveLayout>
        </MemoryRouter>,
      );
    };
    const view = renderAs('TEACHER');
    const bottom = screen.getByRole('navigation', { name: '底部導覽列' });
    expect(bottom.querySelector('a[href="/teacher/chat"]')).toBeNull();
    expect(bottom.querySelectorAll('a')).toHaveLength(5);
    expect(bottom.querySelector('a[href="/teacher/grading"]')).toBeTruthy();
    expect(document.querySelector('a[href="/teacher/chat"]')).toBeTruthy();
    view.unmount();

    renderAs('ASSISTANT');
    expect(document.querySelector('a[href="/teacher/chat"]')).toBeNull();
  });

  it('renders all 5 Student navigation routes, server pill, and unread badge', () => {
    mockUseAuth.mockReturnValue(
      makeAuth({
        user: { id: 's1', role: 'STUDENT', name: '陳小華', studentProfile: { id: 'sp1' } },
      }),
    );

    render(
      <MemoryRouter initialEntries={['/student']}>
        <ResponsiveLayout unreadNotificationCount={3}>
          <div>Student Content</div>
        </ResponsiveLayout>
      </MemoryRouter>,
    );

    expect(screen.getByText('Student Content')).toBeInTheDocument();
    const expectedPaths = [
      '/student',
      '/student/assignments',
      '/student/exams',
      '/student/materials',
      '/student/submissions',
      '/student/notifications',
      '/student/servers',
    ];
    for (const path of expectedPaths) {
      expect(document.querySelector(`a[href="${path}"]`)).toBeTruthy();
    }
    expect(screen.getByTitle('切換教師伺服器')).toBeInTheDocument();
    expect(screen.getByLabelText('通知 (3 則未讀)')).toBeInTheDocument();
  });

  it.each(['TEACHER', 'STUDENT'] as const)('%s 側邊欄的每個連結都有對應頁面', (role) => {
    mockUseAuth.mockReturnValue(makeAuth({ user: { id: 'u1', role, name: '使用者' } }));
    render(
      <MemoryRouter>
        <ResponsiveLayout unreadNotificationCount={0} />
      </MemoryRouter>,
    );
    const hrefs = [...document.querySelectorAll('aside a, nav a')].map((a) => a.getAttribute('href')!);
    expect(hrefs.length).toBeGreaterThan(5);
    expect(hrefs.filter((h) => matchRoutes(router.routes, h)?.at(-1)?.route.path === '*')).toEqual([]);
  });

  it('enforces RouteGuard authentication, role, and guestOnly rules', () => {
    // 1. Unauthenticated -> redirected to /login
    mockUseAuth.mockReturnValue(makeAuth({ user: null, accessToken: null, isAuthenticated: false }));
    const { unmount } = render(
      <MemoryRouter initialEntries={['/teacher']}>
        <Routes>
          <Route
            path="/teacher"
            element={
              <RouteGuard requireAuth allowedRoles={['TEACHER']}>
                <div>Secret Teacher</div>
              </RouteGuard>
            }
          />
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Login Page')).toBeInTheDocument();
    unmount();

    // 2. Wrong role -> redirected to /unauthorized
    mockUseAuth.mockReturnValue(
      makeAuth({ user: { id: 's1', role: 'STUDENT', name: 'Student' } }),
    );
    const { unmount: unmount2 } = render(
      <MemoryRouter initialEntries={['/teacher']}>
        <Routes>
          <Route
            path="/teacher"
            element={
              <RouteGuard requireAuth allowedRoles={['TEACHER']}>
                <div>Secret Teacher</div>
              </RouteGuard>
            }
          />
          <Route path="/unauthorized" element={<div>Unauthorized</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Unauthorized')).toBeInTheDocument();
    unmount2();

    // 3. Authenticated student hitting guestOnly /login -> redirected to /student
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route
            path="/login"
            element={
              <RouteGuard guestOnly>
                <div>Login Form</div>
              </RouteGuard>
            }
          />
          <Route path="/student" element={<div>Student Home</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Student Home')).toBeInTheDocument();
  });
});
