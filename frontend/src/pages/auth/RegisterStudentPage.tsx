import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '@/api/auth';
import { ApiError } from '@/api/client';
import { formatInviteCodeInput } from '@/components/student/studentHelpers';
import { useAuth } from '@/context/AuthContext';

export const RegisterStudentPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [inviteCode, setInviteCode] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const data = await authApi.registerStudent({
        inviteCode,
        name: name.trim(),
        username: username.trim(),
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

      navigate('/student', { replace: true });
    } catch (err: unknown) {
      if (ApiError.isApiError(err)) {
        setError(err.message || '註冊失敗，請確認邀請碼與資料');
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
            學生以邀請碼加入
          </h1>
          <p className="mt-2 text-sm text-on-surface-variant">
            請輸入教師提供的班級邀請碼完成註冊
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
              htmlFor="student-invite"
              className="block text-sm font-medium text-on-surface"
            >
              班級邀請碼
            </label>
            <input
              id="student-invite"
              type="text"
              required
              value={inviteCode}
              onChange={(e) => setInviteCode(formatInviteCodeInput(e.target.value))}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm font-mono uppercase tracking-wider"
              placeholder="例如：AB3D-7K9M"
            />
          </div>

          <div>
            <label
              htmlFor="student-name"
              className="block text-sm font-medium text-on-surface"
            >
              真實姓名
            </label>
            <input
              id="student-name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="例如：陳大華"
            />
          </div>

          <div>
            <label
              htmlFor="student-username"
              className="block text-sm font-medium text-on-surface"
            >
              使用者帳號
            </label>
            <input
              id="student-username"
              type="text"
              autoComplete="username"
              required
              minLength={3}
              maxLength={40}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="m3-filled-input mt-1.5 block w-full px-4 py-3 text-sm"
              placeholder="自訂帳號，至少 3 個字"
            />
          </div>

          <div>
            <label
              htmlFor="student-password"
              className="block text-sm font-medium text-on-surface"
            >
              設定密碼
            </label>
            <input
              id="student-password"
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
            {isSubmitting ? '驗證加入中...' : '加入班級並進入系統'}
          </button>
        </form>

        <div className="mt-8 border-t border-outline-variant/60 pt-6 text-center text-sm text-on-surface-variant">
          已有學生帳號？{' '}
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

export default RegisterStudentPage;
