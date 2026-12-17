import React from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { RouteGuard } from '@/components/auth/RouteGuard';
import { Spinner } from '@/components/common';
import { ResponsiveLayout } from '@/layouts/ResponsiveLayout';

// Auth Pages
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterTeacherPage } from '@/pages/auth/RegisterTeacherPage';
import { RegisterStudentPage } from '@/pages/auth/RegisterStudentPage';

// Teacher Pages
import { TeacherDashboardPage } from '@/pages/teacher/TeacherDashboardPage';
import { ClassesPage } from '@/pages/teacher/ClassesPage';
import { AssignmentsPage } from '@/pages/teacher/AssignmentsPage';
import { GradingWorkspacePage } from '@/pages/teacher/GradingWorkspacePage';
import { GradebookPage } from '@/pages/teacher/GradebookPage';
import { AnnouncementsPage } from '@/pages/teacher/AnnouncementsPage';

// Student Pages
import { StudentDashboardPage } from '@/pages/student/StudentDashboardPage';
import { StudentAssignmentsPage } from '@/pages/student/StudentAssignmentsPage';
import { StudentSubmissionsPage } from '@/pages/student/StudentSubmissionsPage';
import { ServerManagerPage } from '@/pages/student/ServerManagerPage';
import { StudentNotificationsPage } from '@/pages/student/StudentNotificationsPage';

// Common Pages
import { MaterialsPage } from '@/pages/common/MaterialsPage';
import { AiSettingsPage } from '@/pages/common/AiSettingsPage';
import { UnauthorizedPage } from '@/pages/common/UnauthorizedPage';
import { NotFoundPage } from '@/pages/common/NotFoundPage';

// 帶著 Markdown 套件，只有老師會用到，開這一頁才下載
const AiChatPage = React.lazy(() => import('@/pages/teacher/AiChatPage').then((m) => ({ default: m.AiChatPage })));
const chatElement = (
  <RouteGuard allowedRoles={['TEACHER']}>
    <React.Suspense fallback={<Spinner />}>
      <AiChatPage />
    </React.Suspense>
  </RouteGuard>
);

const RootRedirect: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-surface-container"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-on-surface-variant">載入系統中...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Navigate
      to={user.role === 'STUDENT' ? '/student' : '/teacher'}
      replace
    />
  );
};

export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootRedirect />,
  },
  // Guest-only routes
  {
    path: '/login',
    element: (
      <RouteGuard guestOnly>
        <LoginPage />
      </RouteGuard>
    ),
  },
  {
    path: '/register',
    element: (
      <RouteGuard guestOnly>
        <RegisterTeacherPage />
      </RouteGuard>
    ),
  },
  {
    path: '/register/student',
    element: (
      <RouteGuard guestOnly>
        <RegisterStudentPage />
      </RouteGuard>
    ),
  },

  // Teacher portal routes wrapped in ResponsiveLayout
  {
    path: '/teacher',
    element: (
      <RouteGuard requireAuth allowedRoles={['TEACHER', 'ASSISTANT']}>
        <ResponsiveLayout />
      </RouteGuard>
    ),
    children: [
      { index: true, element: <TeacherDashboardPage /> },
      { path: 'classes', element: <ClassesPage /> },
      // key 不同，切換兩頁時才不會沿用對方的表單與選取狀態
      { path: 'assignments', element: <AssignmentsPage key="assignments" /> },
      { path: 'exams', element: <AssignmentsPage key="exams" examOnly /> },
      { path: 'grading', element: <GradingWorkspacePage /> },
      { path: 'grading/:assignmentId', element: <GradingWorkspacePage /> },
      { path: 'gradebook', element: <GradebookPage /> },
      { path: 'materials', element: <MaterialsPage /> },
      { path: 'announcements', element: <AnnouncementsPage /> },
      { path: 'ai-settings', element: <AiSettingsPage /> },
      // 助教不能用 AI 對話：導覽看不到，直接輸入網址也進不去
      { path: 'chat', element: chatElement },
      { path: 'chat/:chatId', element: chatElement },
    ],
  },

  // Student portal routes wrapped in ResponsiveLayout
  {
    path: '/student',
    element: (
      <RouteGuard requireAuth allowedRoles={['STUDENT']}>
        <ResponsiveLayout />
      </RouteGuard>
    ),
    children: [
      { index: true, element: <StudentDashboardPage /> },
      { path: 'servers', element: <ServerManagerPage /> },
      { path: 'assignments', element: <StudentAssignmentsPage key="assignments" /> },
      { path: 'exams', element: <StudentAssignmentsPage key="exams" examOnly /> },
      { path: 'materials', element: <MaterialsPage /> },
      { path: 'submissions', element: <StudentSubmissionsPage /> },
      { path: 'notifications', element: <StudentNotificationsPage /> },
    ],
  },

  // Common error routes
  {
    path: '/unauthorized',
    element: <UnauthorizedPage />,
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
]);
