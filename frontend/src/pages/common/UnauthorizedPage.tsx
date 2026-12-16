import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';

export const UnauthorizedPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const handleReturnHome = () => {
    if (!user) {
      navigate('/login', { replace: true });
    } else if (user.role === 'STUDENT') {
      navigate('/student', { replace: true });
    } else {
      navigate('/teacher', { replace: true });
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-container px-4 py-12">
      <div className="w-full max-w-md rounded-[28px] bg-surface p-8 text-center shadow-sm ring-1 ring-outline-variant/60">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-error-container text-on-error-container">
          <svg
            className="h-8 w-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-on-surface">
          無權限存取此頁面
        </h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          您的帳號角色無法存取所請求的功能。請確認您登入的身分。
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={handleReturnHome}
            className="m3-press inline-flex min-h-[44px] items-center rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-sm hover:opacity-92"
          >
            返回首頁
          </button>
          <Link
            to="/login"
            className="m3-press inline-flex min-h-[44px] items-center rounded-full border border-outline-variant bg-surface-container-low px-5 py-2.5 text-sm font-semibold text-on-surface hover:bg-surface-container-high"
          >
            切換帳號
          </Link>
        </div>
      </div>
    </div>
  );
};
