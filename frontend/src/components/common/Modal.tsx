import React, { useEffect, useRef } from 'react';
import { cn } from './utils';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  className?: string;
}

const sizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-[95vw] h-[90vh]',
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdropClick = true,
  closeOnEscape = true,
  ariaLabelledBy = 'modal-title',
  ariaDescribedBy = 'modal-description',
  className,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previouslyFocusedElementRef.current = document.activeElement as HTMLElement;
      document.body.style.overflow = 'hidden';

      const frameId = requestAnimationFrame(() => {
        const root = modalRef.current;
        if (!root || root.contains(document.activeElement)) return;
        const target =
          root.querySelector<HTMLElement>('[autofocus]') ??
          root.querySelector<HTMLElement>(
            'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
          ) ??
          root;
        target.focus();
      });

      return () => {
        cancelAnimationFrame(frameId);
        document.body.style.overflow = '';
        if (previouslyFocusedElementRef.current) {
          previouslyFocusedElementRef.current.focus();
        }
      };
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (closeOnEscape && e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            last.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === last) {
            first.focus();
            e.preventDefault();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeOnEscape, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="presentation"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-sm transition-opacity"
        aria-hidden="true"
        onClick={() => {
          if (closeOnBackdropClick) {
            onClose();
          }
        }}
      />

      {/* Modal Dialog Box */}
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? ariaLabelledBy : undefined}
        aria-describedby={description ? ariaDescribedBy : undefined}
        tabIndex={-1}
        className={cn(
          'relative w-full bg-surface-container-high text-on-surface rounded-[28px] shadow-xl border border-outline-variant/60 z-10 flex flex-col max-h-[90vh] overflow-hidden focus:outline-none',
          sizeClasses[size],
          className,
        )}
      >
        {(title || description) && (
          <div className="px-6 py-4 border-b border-outline-variant/50 flex items-start justify-between gap-4">
            <div>
              {title && (
                <h2
                  id={ariaLabelledBy}
                  className="text-lg font-semibold text-on-surface"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p
                  id={ariaDescribedBy}
                  className="text-sm text-on-surface-variant mt-1"
                >
                  {description}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="關閉視窗"
              className="m3-press inline-flex items-center justify-center min-h-[44px] min-w-[44px] -mr-2 -mt-2 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest rounded-full transition-colors"
            >
              <svg
                className="w-5 h-5"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* relative：讓 sr-only 的檔案欄位跟著這層捲動，否則會撐高外層，聚焦時整個視窗被捲走 */}
        <div className="relative px-6 py-4 overflow-y-auto flex-1 text-on-surface text-sm">
          {children}
        </div>

        {footer && (
          <div className="px-6 py-3 bg-surface-container border-t border-outline-variant/50 flex items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
