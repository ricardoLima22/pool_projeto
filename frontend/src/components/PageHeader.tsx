'use client';

import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import NotificationBell from '@/components/NotificationBell';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  backLabel?: string;
  backButtonId?: string;
  actions?: React.ReactNode;
  maxWidthClass?: string;
  showNotifications?: boolean;
}

export default function PageHeader({
  title,
  subtitle,
  onBack,
  backLabel = 'Voltar',
  backButtonId,
  actions,
  maxWidthClass = 'max-w-4xl',
  showNotifications = true,
}: PageHeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div
        className={cn(
          'mx-auto px-3.5 sm:px-4 py-3.5 sm:py-4 pt-[calc(1rem+env(safe-area-inset-top))] flex items-center justify-between gap-2',
          maxWidthClass,
        )}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            id={backButtonId}
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className="text-slate-800 hover:text-slate-600 transition-colors p-1.5 -ml-1.5 shrink-0 rounded-lg"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-bold tracking-tight text-slate-800 leading-tight truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-[11px] sm:text-xs text-slate-500 truncate mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {(actions || showNotifications) && (
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {actions}
            {showNotifications && <NotificationBell variant="dark" />}
          </div>
        )}
      </div>
    </header>
  );
}
