import React, { useRef, useId } from 'react';
import { cn } from './utils';

export interface TabItem {
  id: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: string | number;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
  variant?: 'underline' | 'pills';
  ariaLabel?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  items,
  activeId,
  onChange,
  className,
  variant = 'underline',
  ariaLabel = '頁籤切換',
}) => {
  const tabListRef = useRef<HTMLDivElement>(null);
  const baseId = useId();

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const enabledItems = items.filter((item) => !item.disabled);
    const enabledCurrentIndex = enabledItems.findIndex((item) => item.id === items[currentIndex].id);

    let nextItem: TabItem | undefined;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextIndex = (enabledCurrentIndex + 1) % enabledItems.length;
      nextItem = enabledItems[nextIndex];
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevIndex = (enabledCurrentIndex - 1 + enabledItems.length) % enabledItems.length;
      nextItem = enabledItems[prevIndex];
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextItem = enabledItems[0];
    } else if (e.key === 'End') {
      e.preventDefault();
      nextItem = enabledItems[enabledItems.length - 1];
    }

    if (nextItem) {
      onChange(nextItem.id);
      const button = tabListRef.current?.querySelector<HTMLButtonElement>(
        `[data-tab-id="${nextItem.id}"]`,
      );
      button?.focus();
    }
  };

  return (
    <div
      ref={tabListRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-1 overflow-x-auto scrollbar-none',
        variant === 'underline'
          ? 'border-b border-outline-variant/60'
          : 'bg-surface-container-high p-1 rounded-full',
        className,
      )}
    >
      {items.map((tab, index) => {
        const isSelected = tab.id === activeId;
        const tabId = `${baseId}-tab-${tab.id}`;
        const panelId = `${baseId}-panel-${tab.id}`;

        if (variant === 'pills') {
          return (
            <button
              key={tab.id}
              role="tab"
              id={tabId}
              data-tab-id={tab.id}
              aria-controls={panelId}
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              disabled={tab.disabled}
              onClick={() => !tab.disabled && onChange(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                'm3-press inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] rounded-full text-sm transition-all select-none',
                'disabled:opacity-40 disabled:cursor-not-allowed',
                isSelected
                  ? 'bg-secondary-container text-on-secondary-container font-semibold'
                  : 'text-on-surface-variant font-medium hover:text-on-surface hover:bg-surface-container-highest/60',
              )}
            >
              {tab.icon && <span aria-hidden="true" className="shrink-0">{tab.icon}</span>}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={cn(
                    'px-2 py-0.5 text-xs rounded-full font-medium',
                    isSelected
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-container-highest text-on-surface-variant',
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        }

        return (
          <button
            key={tab.id}
            role="tab"
            id={tabId}
            data-tab-id={tab.id}
            aria-controls={panelId}
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => !tab.disabled && onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              'inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[44px] border-b-2 text-sm transition-all select-none -mb-px',
              'disabled:opacity-40 disabled:cursor-not-allowed',
              isSelected
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-on-surface-variant font-medium hover:text-on-surface hover:border-outline-variant',
            )}
          >
            {tab.icon && <span aria-hidden="true" className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                className={cn(
                  'px-2 py-0.5 text-xs rounded-full font-medium',
                  isSelected
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-surface-container-high text-on-surface-variant',
                )}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export interface TabPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  id: string;
  activeId: string;
}

export const TabPanel: React.FC<TabPanelProps> = ({
  id,
  activeId,
  children,
  className,
  ...rest
}) => {
  const isSelected = id === activeId;
  if (!isSelected) return null;

  return (
    <div
      role="tabpanel"
      className={cn('pt-4 rounded-xl cursor-default outline-none', className)}
      {...rest}
    >
      {children}
    </div>
  );
};
