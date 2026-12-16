import React from 'react';
import { cn } from './utils';

export interface SpinnerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}

const spinnerSizes = {
  sm: 'w-4 h-4 border-2',
  md: 'w-8 h-8 border-2',
  lg: 'w-12 h-12 border-4',
};

export const Spinner: React.FC<SpinnerProps> = ({
  size = 'md',
  label = '載入中',
  className,
  ...rest
}) => {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn('inline-flex items-center justify-center', className)}
      {...rest}
    >
      <div
        className={cn(
          'animate-spin rounded-full border-outline-variant border-t-primary',
          spinnerSizes[size],
        )}
      />
      <span className="sr-only">{label}</span>
    </div>
  );
};

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
  width?: string | number;
  height?: string | number;
  rounded?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className,
  width,
  height,
  rounded = 'rounded-lg',
  style,
  ...rest
}) => {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse bg-surface-container-highest',
        rounded,
        className,
      )}
      style={{
        width,
        height,
        ...style,
      }}
      {...rest}
    />
  );
};

export const LoadingCard: React.FC<{ rows?: number; className?: string }> = ({
  rows = 3,
  className,
}) => {
  return (
    <div
      role="status"
      aria-label="正在載入內容"
      className={cn(
        'p-6 bg-surface-container-low rounded-[20px] border border-outline-variant/60 space-y-4',
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
        <div className="space-y-2 flex-1">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-1/4" />
        </div>
      </div>
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 w-full" />
        ))}
      </div>
      <span className="sr-only">載入中...</span>
    </div>
  );
};

export const LoadingTable: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 4,
  columns = 4,
}) => {
  return (
    <div
      role="status"
      aria-label="正在載入表格資料"
      className="w-full bg-surface-container-low rounded-[20px] border border-outline-variant/60 overflow-hidden"
    >
      <div className="p-4 bg-surface-container border-b border-outline-variant/60 flex gap-4">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      <div className="divide-y divide-outline-variant/40 p-2">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="p-3 flex gap-4">
            {Array.from({ length: columns }).map((_, c) => (
              <Skeleton key={c} className="h-4 flex-1" />
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">資料載入中...</span>
    </div>
  );
};

export const LoadingPage: React.FC<{ message?: string }> = ({
  message = '載入中，請稍候...',
}) => {
  return (
    <div
      role="status"
      className="min-h-[400px] flex flex-col items-center justify-center p-8 text-center"
    >
      <Spinner size="lg" label={message} />
      <p className="mt-4 text-sm font-medium text-on-surface-variant">{message}</p>
    </div>
  );
};
