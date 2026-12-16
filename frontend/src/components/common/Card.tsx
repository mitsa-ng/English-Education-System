import React from 'react';
import { cn } from './utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  hoverable?: boolean;
}

export const Card: React.FC<CardProps> = ({
  children,
  className,
  hoverable = false,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'bg-surface-container-low text-on-surface border border-outline-variant/60 rounded-[20px] shadow-xs overflow-hidden',
        hoverable
          ? 'm3-tile hover:border-outline/70 hover:shadow-sm transition-all duration-200'
          : '',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
};

export interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  bordered?: boolean;
}

export const CardHeader: React.FC<CardHeaderProps> = ({
  children,
  className,
  bordered = false,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'px-5 py-4',
        bordered ? 'border-b border-outline-variant/60' : '',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
};

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  children,
  className,
  ...rest
}) => {
  return (
    <h3
      className={cn(
        'text-base sm:text-lg font-semibold text-on-surface tracking-tight',
        className,
      )}
      {...rest}
    >
      {children}
    </h3>
  );
};

export const CardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  children,
  className,
  ...rest
}) => {
  return (
    <p
      className={cn('text-sm text-on-surface-variant mt-1', className)}
      {...rest}
    >
      {children}
    </p>
  );
};

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  children,
  className,
  ...rest
}) => {
  return (
    <div className={cn('px-5 py-4', className)} {...rest}>
      {children}
    </div>
  );
};

export interface CardFooterProps extends React.HTMLAttributes<HTMLDivElement> {
  bordered?: boolean;
}

export const CardFooter: React.FC<CardFooterProps> = ({
  children,
  className,
  bordered = false,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'px-5 py-3 bg-surface-container flex items-center justify-between',
        bordered ? 'border-t border-outline-variant/60' : '',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
};
