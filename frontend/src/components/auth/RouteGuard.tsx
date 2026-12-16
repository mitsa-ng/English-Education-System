import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth, type UserRole } from '@/context/AuthContext';

export interface RouteGuardProps {
  children: React.ReactElement;
  requireAuth?: boolean;
  guestOnly?: boolean;
  allowedRoles?: UserRole[];
  redirectTo?: string;
}

export const RouteGuard: React.FC<RouteGuardProps> = ({
  children,
  requireAuth = false,
  guestOnly = false,
  allowedRoles,
  redirectTo,
}) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-surface-container"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-on-surface-variant font-medium">載入系統中...</p>
        </div>
      </div>
    );
  }

  // Guest-only routes (e.g. login, register)
  if (guestOnly && isAuthenticated && user) {
    if (redirectTo) {
      return <Navigate to={redirectTo} replace />;
    }
    const defaultTarget = user.role === 'STUDENT' ? '/student' : '/teacher';
    return <Navigate to={defaultTarget} replace />;
  }

  // Authenticated-only routes
  if (requireAuth && !isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Role validation
  if (allowedRoles && allowedRoles.length > 0 && user) {
    const hasRole = allowedRoles.includes(user.role);
    if (!hasRole) {
      return <Navigate to="/unauthorized" replace />;
    }
  }

  return children;
};
