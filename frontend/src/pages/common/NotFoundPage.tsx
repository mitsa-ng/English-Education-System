import React from 'react';
import { Link } from 'react-router-dom';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-container px-4 py-12">
      <div className="w-full max-w-md rounded-[28px] bg-surface p-8 text-center shadow-sm ring-1 ring-outline-variant/60">
        <p className="text-base font-semibold text-primary">404</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-on-surface">
          找不到此頁面
        </h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          抱歉，您所尋找的頁面不存在或已被移除。
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="m3-press inline-flex min-h-[44px] items-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-primary shadow-sm hover:opacity-92"
          >
            返回系統首頁
          </Link>
        </div>
      </div>
    </div>
  );
};
