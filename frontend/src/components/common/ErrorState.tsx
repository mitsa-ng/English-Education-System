import React from 'react';
import { cn } from './utils';
import { Button } from './Button';

export interface ErrorStateProps {
  title?: string;
  message?: string;
  errorCode?: string | number;
  onRetry?: () => void;
  retryText?: string;
  secondaryActionText?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = '載入失敗',
  message = '發生非預期的錯誤，請檢查網路連線或稍後再試。',
  errorCode,
  onRetry,
  retryText = '重新載入',
  secondaryActionText,
  onSecondaryAction,
  className,
}) => {
  return (
    <div
      role="alert"
      className={cn(
        'w-full p-8 rounded-[24px] border border-error/30 bg-error-container/60 text-on-error-container flex flex-col items-center justify-center text-center',
        className,
      )}
    >
      <div className="w-12 h-12 rounded-2xl bg-error-container border border-error/30 flex items-center justify-center text-error mb-4">
        <svg
          className="w-6 h-6"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          />
        </svg>
      </div>

      <h3 className="text-base sm:text-lg font-semibold text-on-error-container tracking-tight mb-1">
        {title}
      </h3>

      <p className="text-sm text-on-error-container/90 max-w-md mb-2 leading-relaxed">
        {message}
      </p>

      {errorCode && (
        <span className="inline-block px-2.5 py-1 mb-6 text-xs font-mono font-medium text-on-error-container bg-error-container rounded-lg border border-error/30">
          代碼: {errorCode}
        </span>
      )}

      <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
        {onRetry && (
          <Button
            variant="primary"
            onClick={onRetry}
            leftIcon={
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            }
          >
            {retryText}
          </Button>
        )}
        {secondaryActionText && onSecondaryAction && (
          <Button variant="outline" onClick={onSecondaryAction}>
            {secondaryActionText}
          </Button>
        )}
      </div>
    </div>
  );
};
