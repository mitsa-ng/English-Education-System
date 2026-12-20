import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link, Outlet } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Home,
  Library,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Sparkles,
  Sun,
  Table2,
  Timer,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { serverManager } from '../api/serverManager';
import { notificationsApi } from '../api/notifications';
import { cn } from '../utils/cn';
import { WelcomeGuide } from '../components/common/WelcomeGuide';

export interface NavItemConfig {
  id: string;
  label: string;
  path: string;
  icon: React.ReactNode;
  badge?: number | string;
  exact?: boolean;
}

export interface ResponsiveLayoutProps {
  children?: React.ReactNode;
  navItems?: NavItemConfig[];
  activeServerName?: string;
  isServerConnected?: boolean;
  onServerClick?: () => void;
  unreadNotificationCount?: number;
  onNotificationClick?: () => void;
  containerMaxWidth?: '5xl' | '7xl' | 'full';
}

const THEME_STORAGE_KEY = 'eet_theme';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const ResponsiveLayout: React.FC<ResponsiveLayoutProps> = ({
  children,
  navItems: customNavItems,
  activeServerName,
  isServerConnected = true,
  onServerClick,
  unreadNotificationCount,
  onNotificationClick,
  containerMaxWidth = '7xl',
}) => {
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [liveServerName, setLiveServerName] = useState<string>(
    () => serverManager.getActiveServer().name,
  );
  const [fetchedUnreadCount, setFetchedUnreadCount] = useState<number>(0);

  // Apply theme class to document root
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Keep active server name synced with serverManager
  useEffect(() => {
    setLiveServerName(serverManager.getActiveServer().name);
    return serverManager.onActiveServerChange((server) => {
      setLiveServerName(server.name);
    });
  }, []);

  // Fetch unread notification count for Student role and stay synced on ees:notifications-changed
  useEffect(() => {
    if (unreadNotificationCount !== undefined || !isAuthenticated || user?.role !== 'STUDENT') {
      return;
    }
    let cancelled = false;
    const fetchUnread = () => {
      notificationsApi
        .list({ unreadOnly: true, limit: 1 })
        .then((res) => {
          if (!cancelled) {
            setFetchedUnreadCount(res.pagination?.total ?? res.data.length);
          }
        })
        .catch(() => {
          // Ignore transient notification badge fetch errors
        });
    };
    fetchUnread();
    window.addEventListener('ees:notifications-changed', fetchUnread);
    return () => {
      cancelled = true;
      window.removeEventListener('ees:notifications-changed', fetchUnread);
    };
  }, [unreadNotificationCount, isAuthenticated, user?.role, location.pathname]);

  // Close mobile drawer on route change
  useEffect(() => {
    setIsMobileDrawerOpen(false);
  }, [location.pathname]);

  // Handle escape key to close mobile drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMobileDrawerOpen) {
        setIsMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileDrawerOpen]);

  const effectiveUnreadCount = unreadNotificationCount ?? fetchedUnreadCount;
  const effectiveServerName = activeServerName ?? liveServerName;

  const defaultTeacherNav: NavItemConfig[] = [
    {
      id: 'teacher-dashboard',
      label: '教師首頁',
      path: '/teacher',
      exact: true,
      icon: <Home className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    ...(user?.role === 'TEACHER'
      ? [
          {
            id: 'teacher-ai-chat',
            label: 'AI 助教',
            path: '/teacher/chat',
            icon: <MessageSquare className="h-5 w-5 shrink-0" aria-hidden="true" />,
          },
        ]
      : []),
    {
      id: 'teacher-classes',
      label: '班級管理',
      path: '/teacher/classes',
      icon: <GraduationCap className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-assignments',
      label: '作業管理',
      path: '/teacher/assignments',
      icon: <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-exams',
      label: '大型考試',
      path: '/teacher/exams',
      icon: <Timer className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-grading',
      label: '批改工作區',
      path: '/teacher/grading',
      icon: <ClipboardCheck className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-gradebook',
      label: '成績總表',
      path: '/teacher/gradebook',
      icon: <Table2 className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-materials',
      label: '教材管理',
      path: '/teacher/materials',
      icon: <Library className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-announcements',
      label: '班級公告',
      path: '/teacher/announcements',
      icon: <Megaphone className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'teacher-ai-settings',
      label: 'AI 服務設定',
      path: '/teacher/ai-settings',
      icon: <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
  ];

  const defaultStudentNav: NavItemConfig[] = [
    {
      id: 'student-dashboard',
      label: '學習首頁',
      path: '/student',
      exact: true,
      icon: <Home className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'student-assignments',
      label: '我的作業',
      path: '/student/assignments',
      icon: <BookOpen className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'student-exams',
      label: '大型考試',
      path: '/student/exams',
      icon: <Timer className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'student-materials',
      label: '班級教材',
      path: '/student/materials',
      icon: <Library className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'student-submissions',
      label: '提交紀錄',
      path: '/student/submissions',
      icon: <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'student-notifications',
      label: '通知中心',
      path: '/student/notifications',
      badge: effectiveUnreadCount > 0 ? effectiveUnreadCount : undefined,
      icon: <Bell className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'student-servers',
      label: '伺服器設定',
      path: '/student/servers',
      icon: <Server className="h-5 w-5 shrink-0" aria-hidden="true" />,
    },
  ];

  const isTeacherRole = user?.role === 'TEACHER' || user?.role === 'ASSISTANT';
  const effectiveNavItems =
    customNavItems || (isTeacherRole ? defaultTeacherNav : defaultStudentNav);

  // Mobile bottom nav shows up to 5 primary destinations to avoid crowding/overflow on 375px screens
  // AI 助教不佔底部列：手機從抽屜進入，底部維持原本的五個
  const bottomNavItems = effectiveNavItems.filter((item) => item.id !== 'teacher-ai-chat').slice(0, 5);

  const isNavItemActive = (item: NavItemConfig): boolean => {
    if (item.exact) {
      return location.pathname === item.path;
    }
    return location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
      navigate('/login', { replace: true });
    }
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const containerWidthClass =
    containerMaxWidth === '5xl'
      ? 'max-w-5xl'
      : containerMaxWidth === 'full'
        ? 'max-w-full'
        : 'max-w-[1440px]';

  // 對話頁自己排滿整個高度、自己捲動
  const isFullHeight = location.pathname.startsWith('/teacher/chat');

  const roleLabel =
    user?.role === 'TEACHER' ? '教師' : user?.role === 'ASSISTANT' ? '助教' : '學生';

  return (
    <div className="h-screen w-full bg-surface-container text-on-surface flex flex-col overflow-hidden">
      {user && <WelcomeGuide key={user.id} user={user} />}
      {/* Top Floating App Bar */}
      <header className="shrink-0 z-30 h-16 bg-surface-container/95 backdrop-blur-sm border-b border-outline-variant/50 flex items-center px-3 sm:px-5">
        <div className="w-full flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Mobile menu + Brand + Desktop collapse */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="開啟功能選單"
              className="md:hidden m3-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-full text-on-surface-variant hover:bg-surface-container-high"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <Link
              to="/"
              aria-label="英語教學輔助系統"
              className="flex items-center gap-2.5 min-h-[44px] font-bold text-on-surface text-base sm:text-lg rounded-xl px-1.5 hover:text-primary transition-colors"
            >
              <img src="/icons/icon.svg" alt="" className="h-9 w-9 shrink-0" />
              <span className="hidden sm:inline truncate">英語教學輔助系統</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((prev) => !prev)}
              aria-label={isSidebarCollapsed ? '展開側邊導覽列' : '收合側邊導覽列'}
              className="hidden md:inline-flex m3-press items-center justify-center min-h-[44px] min-w-[44px] ml-1 rounded-full text-on-surface-variant hover:bg-surface-container-high"
            >
              {isSidebarCollapsed ? (
                <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Right: Server Selector + Theme Toggle + Notifications + User */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {(user?.role === 'STUDENT' || activeServerName) && (
              <button
                type="button"
                onClick={onServerClick || (() => navigate('/student/servers'))}
                title="切換教師伺服器"
                className="m3-press hidden sm:inline-flex items-center gap-2 px-3 min-h-[44px] rounded-full border border-outline-variant bg-surface-container-low hover:bg-surface-container-high text-xs font-medium text-on-surface"
              >
                <span
                  className={cn(
                    'h-2 w-2 rounded-full shrink-0',
                    isServerConnected ? 'bg-success' : 'bg-error',
                  )}
                  aria-hidden="true"
                />
                <span className="max-w-[100px] sm:max-w-[150px] truncate">
                  {effectiveServerName || '本地/預設伺服器'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? '切換為淺色模式' : '切換為深色模式'}
              className="m3-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-full text-on-surface-variant hover:bg-surface-container-high"
            >
              {theme === 'dark' ? (
                <Sun className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Moon className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            {(user?.role === 'STUDENT' || onNotificationClick) && (
              <button
                type="button"
                onClick={onNotificationClick || (() => navigate('/student/notifications'))}
                aria-label={`通知 (${effectiveUnreadCount} 則未讀)`}
                className="relative m3-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-full text-on-surface-variant hover:bg-surface-container-high"
              >
                <Bell className="h-5 w-5" aria-hidden="true" />
                {effectiveUnreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 text-[10px] font-bold bg-error text-on-error rounded-full flex items-center justify-center">
                    {effectiveUnreadCount > 99 ? '99+' : effectiveUnreadCount}
                  </span>
                )}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2 pl-2 border-l border-outline-variant/60">
                <div className="hidden sm:flex flex-col text-right">
                  <span className="text-sm font-semibold text-on-surface leading-tight">
                    {user.name}
                  </span>
                  <span className="text-xs text-on-surface-variant">{roleLabel}</span>
                </div>

                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={handleLogout}
                  aria-label="登出帳號"
                  className="m3-press inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-full text-sm font-medium text-on-surface-variant hover:bg-error-container hover:text-on-error-container disabled:opacity-60 transition-colors"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{isLoggingOut ? '登出中...' : '登出'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="m3-press inline-flex items-center justify-center min-h-[44px] px-4 rounded-full bg-primary text-on-primary text-sm font-semibold"
              >
                登入
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace: Desktop Navigation Rail + Elevated Rounded Stage */}
      <div className="flex-1 flex w-full min-w-0 min-h-0 overflow-hidden">
        {/* Desktop Navigation Rail (> 768px) */}
        <aside
          aria-label="主導覽列"
          className={cn(
            'hidden md:flex flex-col h-full bg-surface-container-low border-r border-outline-variant/40 transition-all duration-200 shrink-0 select-none',
            isSidebarCollapsed ? 'w-[72px]' : 'w-60',
          )}
        >
          <nav className="flex-1 py-4 px-2.5 space-y-1.5 overflow-y-auto">
            {effectiveNavItems.map((item) => {
              const isActive = isNavItemActive(item);
              return (
                <Link
                  key={item.id}
                  to={item.path}
                  title={isSidebarCollapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'm3-press flex items-center gap-3 min-h-[44px] rounded-full text-sm transition-colors',
                    isSidebarCollapsed ? 'justify-center px-2' : 'px-4 py-2.5',
                    isActive
                      ? 'bg-secondary-container text-on-secondary-container font-semibold'
                      : 'text-on-surface-variant font-medium hover:bg-surface-container-high hover:text-on-surface',
                  )}
                >
                  <span className="relative flex items-center justify-center">
                    {item.icon}
                    {isSidebarCollapsed && item.badge !== undefined && (
                      <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 text-[10px] font-bold bg-error text-on-error rounded-full flex items-center justify-center">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  {!isSidebarCollapsed && (
                    <span className="flex-1 truncate">{item.label}</span>
                  )}
                  {!isSidebarCollapsed && item.badge !== undefined && (
                    <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-primary-container text-on-primary-container">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {!isSidebarCollapsed && (
            <div className="p-4 border-t border-outline-variant/40 text-xs text-on-surface-variant">
              英語教室管理與作文評閱
            </div>
          )}
        </aside>

        {/* Elevated Rounded Stage (viewport-framed, independently scrollable) */}
        <div className="flex-1 flex w-full min-w-0 min-h-0 md:p-3">
          <div className="flex-1 flex flex-col w-full min-w-0 min-h-0 overflow-y-auto overflow-x-hidden bg-surface md:rounded-[24px] md:border md:border-outline-variant/40">
            <main
              className={cn(
                'w-full flex-1 mx-auto outline-none',
                isFullHeight
                  ? 'flex min-h-0 flex-col pb-16 md:pb-0'
                  : cn('px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-8', containerWidthClass),
              )}
            >
              {children || <Outlet />}
            </main>
          </div>
        </div>
      </div>

      {/* Mobile Navigation Drawer (<= 768px) */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="功能選單">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-xs transition-opacity"
            aria-hidden="true"
            onClick={() => setIsMobileDrawerOpen(false)}
          />

          <div className="fixed inset-y-0 left-0 w-72 max-w-[82vw] bg-surface-container-low shadow-xl flex flex-col z-10 rounded-r-[28px]">
            <div className="p-4 border-b border-outline-variant/50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img src="/icons/icon.svg" alt="" className="h-9 w-9 shrink-0" />
                <span className="font-bold text-on-surface">功能選單</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="關閉選單"
                className="m3-press min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="p-3 space-y-1.5 overflow-y-auto flex-1">
              {effectiveNavItems.map((item) => {
                const isActive = isNavItemActive(item);
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'm3-press flex items-center gap-3 px-4 py-3 min-h-[48px] rounded-full text-sm transition-colors',
                      isActive
                        ? 'bg-secondary-container text-on-secondary-container font-semibold'
                        : 'text-on-surface-variant font-medium hover:bg-surface-container-high hover:text-on-surface',
                    )}
                  >
                    {item.icon}
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-primary-container text-on-primary-container">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            {user && (
              <div className="p-4 border-t border-outline-variant/50 bg-surface-container rounded-br-[28px]">
                <div className="text-sm font-semibold text-on-surface">{user.name}</div>
                <div className="text-xs text-on-surface-variant mt-0.5 mb-3">
                  {user.email || user.username || roleLabel}
                </div>
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={handleLogout}
                  className="m3-press flex w-full min-h-[44px] items-center justify-center gap-2 rounded-full border border-outline-variant bg-surface px-4 text-sm font-semibold text-on-surface hover:bg-error-container hover:text-on-error-container disabled:opacity-60"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {isLoggingOut ? '登出中...' : '登出帳號'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (<= 768px) */}
      <nav
        aria-label="底部導覽列"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface-container-low/95 backdrop-blur-sm border-t border-outline-variant/50 flex items-center justify-around px-1 py-1.5"
      >
        {bottomNavItems.map((item) => {
          const isActive = isNavItemActive(item);
          return (
            <Link
              key={item.id}
              to={item.path}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'm3-press flex flex-col items-center justify-center min-h-[48px] min-w-[48px] flex-1 max-w-[84px] py-1 rounded-2xl text-[11px] transition-colors',
                isActive ? 'text-on-surface font-semibold' : 'text-on-surface-variant font-medium',
              )}
            >
              <span
                className={cn(
                  'relative inline-flex items-center justify-center h-7 w-14 rounded-full transition-colors',
                  isActive ? 'bg-secondary-container text-on-secondary-container' : '',
                )}
              >
                {item.icon}
                {item.badge !== undefined && (
                  <span className="absolute -top-0.5 right-2 min-w-[14px] h-[14px] px-0.5 text-[9px] font-bold bg-error text-on-error rounded-full flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="mt-0.5 leading-tight truncate max-w-full px-0.5">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
};

export default ResponsiveLayout;
