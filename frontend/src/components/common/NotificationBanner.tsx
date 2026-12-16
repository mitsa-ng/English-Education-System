import React from 'react';
import { cn } from './utils';

export type BannerVariant = 'info' | 'success' | 'warning' | 'error';

export interface NotificationBannerProps {
  variant?: BannerVariant;
  title?: string;
  children: React.ReactNode;
  action?: {
    label: string;
    onClick: () => void;
  };
  onDismiss?: () => void;
  className?: string;
}

const variantStyles: Record<
  BannerVariant,
  { bg: string; border: string; text: string; icon: React.ReactNode }
> = {
  info: {
    bg: 'bg-primary-container',
    border: 'border-primary/25',
    text: 'text-on-primary-container',
    icon: (
      <svg className="w-5 h-5 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  success: {
    bg: 'bg-success-container',
    border: 'border-success/30',
    text: 'text-on-success-container',
    icon: (
      <svg className="w-5 h-5 text-success shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  warning: {
    bg: 'bg-warning-container',
    border: 'border-warning/30',
    text: 'text-on-warning-container',
    icon: (
      <svg className="w-5 h-5 text-warning shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
      </svg>
    ),
  },
  error: {
    bg: 'bg-error-container',
    border: 'border-error/30',
    text: 'text-on-error-container',
    icon: (
      <svg className="w-5 h-5 text-error shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
};

export const NotificationBanner: React.FC<NotificationBannerProps> = ({
  variant = 'info',
  title,
  children,
  action,
  onDismiss,
  className,
}) => {
  const current = variantStyles[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'w-full p-4 rounded-2xl border flex items-start gap-3.5',
        current.bg,
        current.border,
        current.text,
        className,
      )}
    >
      <span aria-hidden="true" className="mt-0.5">
        {current.icon}
      </span>

      <div className="flex-1 text-sm">
        {title && <h4 className="font-semibold mb-0.5">{title}</h4>}
        <div className="leading-relaxed opacity-95">{children}</div>
      </div>

      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="shrink-0 text-sm font-semibold underline underline-offset-2 hover:opacity-80 min-h-[44px] px-2 flex items-center rounded-lg"
        >
          {action.label}
        </button>
      )}

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="關閉通知"
          className="shrink-0 -mr-1 -mt-1 p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center opacity-75 hover:opacity-100 rounded-full"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
};
