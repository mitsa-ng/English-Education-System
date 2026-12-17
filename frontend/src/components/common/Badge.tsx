import React from 'react';
import { cn } from './utils';

export type StatusType =
  | 'DRAFT'
  | 'PUBLISHED'
  | 'CLOSED'
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'GRADED'
  | 'RETURNED';

export type BadgeVariant =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger'
  | StatusType;

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  status?: StatusType;
  showDot?: boolean;
  size?: 'sm' | 'md';
}

const statusConfig: Record<
  StatusType,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  DRAFT: {
    label: '草稿',
    bg: 'bg-surface-container-high',
    text: 'text-on-surface-variant',
    border: 'border-outline-variant',
    dot: 'bg-outline',
  },
  PUBLISHED: {
    label: '已發布',
    bg: 'bg-primary-container',
    text: 'text-on-primary-container',
    border: 'border-primary/25',
    dot: 'bg-primary',
  },
  CLOSED: {
    label: '已截止',
    bg: 'bg-surface-container-highest',
    text: 'text-on-surface-variant',
    border: 'border-outline-variant',
    dot: 'bg-outline',
  },
  PENDING: {
    label: '未繳交',
    bg: 'bg-warning-container',
    text: 'text-on-warning-container',
    border: 'border-warning/30',
    dot: 'bg-warning',
  },
  IN_PROGRESS: {
    label: '作答中',
    bg: 'bg-primary-container',
    text: 'text-on-primary-container',
    border: 'border-primary/25',
    dot: 'bg-primary',
  },
  SUBMITTED: {
    label: '已繳交',
    bg: 'bg-secondary-container',
    text: 'text-on-secondary-container',
    border: 'border-secondary/30',
    dot: 'bg-secondary',
  },
  GRADED: {
    label: '已批改',
    bg: 'bg-success-container',
    text: 'text-on-success-container',
    border: 'border-success/30',
    dot: 'bg-success',
  },
  RETURNED: {
    label: '已發還',
    bg: 'bg-tertiary-container',
    text: 'text-on-tertiary-container',
    border: 'border-tertiary/30',
    dot: 'bg-tertiary',
  },
};

const genericVariantConfig: Record<
  'neutral' | 'info' | 'success' | 'warning' | 'danger',
  { bg: string; text: string; border: string; dot: string }
> = {
  neutral: {
    bg: 'bg-surface-container-high',
    text: 'text-on-surface-variant',
    border: 'border-outline-variant',
    dot: 'bg-outline',
  },
  info: {
    bg: 'bg-primary-container',
    text: 'text-on-primary-container',
    border: 'border-primary/25',
    dot: 'bg-primary',
  },
  success: {
    bg: 'bg-success-container',
    text: 'text-on-success-container',
    border: 'border-success/30',
    dot: 'bg-success',
  },
  warning: {
    bg: 'bg-warning-container',
    text: 'text-on-warning-container',
    border: 'border-warning/30',
    dot: 'bg-warning',
  },
  danger: {
    bg: 'bg-error-container',
    text: 'text-on-error-container',
    border: 'border-error/30',
    dot: 'bg-error',
  },
};

export const Badge: React.FC<BadgeProps> = ({
  children,
  className,
  variant,
  status,
  showDot = true,
  size = 'md',
  ...rest
}) => {
  const resolvedKey = status || (variant as StatusType);
  const isStatus = resolvedKey && statusConfig[resolvedKey];

  const config = isStatus
    ? statusConfig[resolvedKey]
    : genericVariantConfig[(variant as keyof typeof genericVariantConfig) || 'neutral'];

  const sizeClasses =
    size === 'sm'
      ? 'px-2.5 py-0.5 text-xs font-medium'
      : 'px-3 py-1 text-xs font-medium';

  const content = children || (isStatus ? statusConfig[resolvedKey].label : null);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border tracking-wide select-none',
        config.bg,
        config.text,
        config.border,
        sizeClasses,
        className,
      )}
      {...rest}
    >
      {showDot && (
        <span
          className={cn('h-1.5 w-1.5 rounded-full shrink-0', config.dot)}
          aria-hidden="true"
        />
      )}
      <span>{content}</span>
    </span>
  );
};
