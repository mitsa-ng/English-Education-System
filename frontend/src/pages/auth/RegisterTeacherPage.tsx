import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '@/api/auth';
import { ApiError } from '@/api/client';
import { useAuth } from '@/context/AuthContext';

export const RegisterTeacherPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const data = await authApi.register({
        name: name.trim(),
        email: email.trim(),
        password,
      });

      const resolvedUser = data.user ?? (await authApi.me());
      login({
        accessToken: data.accessToken,
        expiresIn: data.expiresIn,
        user: resolvedUser,
      });

      navigate('/teacher', { replace: true });
    } catch (err: unknown) {
      if (ApiError.isApiError(err)) {
        setError(err.message || '註冊失敗，請確認資料是否正確');
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('註冊失敗，請稍後再試');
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
            教師帳號註冊
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant">
            建立您的英文教學與班級評閱站點
          </p>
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
              htmlFor="teacher-name"
              className="block text-sm font-medium text-on-surface"
            >
              教師姓名
            </label>
            <input
              id="teacher-name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="例如：王小明"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-email"
              className="block text-sm font-medium text-on-surface"
            >
              電子郵件
            </label>
            <input
              id="teacher-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="teacher@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-password"
              className="block text-sm font-medium text-on-surface"
            >
              密碼
            </label>
            <input
              id="teacher-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="至少 8 碼"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="m3-press flex w-full min-h-[48px] items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-on-primary shadow-sm hover:opacity-95 disabled:opacity-60"
          >
            {isSubmitting ? '註冊中...' : '建立帳號'}
          </button>
        </form>

        <div className="mt-8 border-t border-outline-variant/60 pt-6 text-center text-sm text-on-surface-variant">
          已有帳號？{' '}
          <Link
            to="/login"
            className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline"
          >
            返回登入
          </Link>
        </div>
      </div>
    </div>
  );
};

export default RegisterTeacherPage;
