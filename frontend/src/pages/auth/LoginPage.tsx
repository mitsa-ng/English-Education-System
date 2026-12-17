import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '@/api/auth';
import { ApiError } from '@/api/client';
import { discoveryApi } from '@/api/discovery';
import { useAuth } from '@/context/AuthContext';
import type { DiscoveryInfo } from '@/types/api';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [site, setSite] = useState<DiscoveryInfo | null>(null);

  useEffect(() => {
    discoveryApi
      .getDiscoveryInfo()
      .then((info) => {
        // 剛架好的站還沒有老師，直接帶去建立站長帳號
        if (info.needsSetup) navigate('/register', { replace: true });
        setSite(info);
      })
      .catch(() => undefined); // 拿不到站名不影響登入
  }, [navigate]);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const trimmed = identifier.trim();
      const data = await authApi.login({
        email: trimmed.includes('@') ? trimmed : undefined,
        username: !trimmed.includes('@') ? trimmed : undefined,
        password,
      });

      const resolvedUser = await authApi.me().catch(() => data.user);
      if (!resolvedUser) {
        throw new Error('無法取得使用者資料，請重新登入');
      }
      login({
        accessToken: data.accessToken,
        expiresIn: data.expiresIn,
        user: resolvedUser,
      });

      const destination =
        (location.state as { from?: { pathname?: string } })?.from?.pathname ||
        (resolvedUser.role === 'STUDENT' ? '/student' : '/teacher');
      navigate(destination, { replace: true });
    } catch (err: unknown) {
      if (ApiError.isApiError(err)) {
        setError(err.message || '帳號或密碼錯誤，請重新確認');
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('登入失敗，請稍後再試');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-container px-4 py-12">
      <div className="w-full max-w-md rounded-[28px] bg-surface p-8 shadow-sm ring-1 ring-outline-variant/60">
        <div className="mb-8 text-center">
          <img src="/icons/icon.svg" alt="" className="mx-auto mb-4 h-16 w-16" />
          <h1 className="text-2xl font-bold tracking-tight text-on-surface">
            英文教學與作文評閱系統
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant">
            請輸入帳號密碼登入系統
          </p>
          {site && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-secondary-container px-3 py-1 text-xs font-medium text-on-secondary-container">
              {site.serverName}
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-2xl bg-error-container p-4 text-sm text-on-error-container"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="identifier"
              className="block text-sm font-medium text-on-surface"
            >
              電子郵件或帳號
            </label>
            <input
              id="identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="name@example.com 或 學生帳號"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-on-surface"
            >
              密碼
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="請輸入密碼"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="m3-press flex w-full min-h-[48px] items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-on-primary shadow-sm hover:opacity-95 disabled:opacity-60"
          >
            {isSubmitting ? '登入中...' : '登入'}
          </button>
        </form>

        <div className="mt-8 border-t border-outline-variant/60 pt-6 text-center text-sm text-on-surface-variant space-y-2.5">
          {site?.teacherSignupOpen && (
          <div>
            教師尚未註冊？{' '}
            <Link
              to="/register"
              className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline"
            >
              建立教師帳號
            </Link>
          </div>
          )}
          <div>
            學生持有邀請碼？{' '}
            <Link
              to="/register/student"
              className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline"
            >
              以邀請碼註冊
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
