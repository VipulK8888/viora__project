import React from 'react';
import { formatINR } from '@viora/shared';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export function Money({
  value,
  className = '',
}: {
  value: number | string | null | undefined;
  className?: string;
}) {
  return <span className={`tabular-nums ${className}`}>{formatINR(value ?? 0)}</span>;
}

const BADGE_STYLES: Record<string, string> = {
  PAID: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  ACTIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  PARTIAL: 'bg-amber-50 text-amber-800 ring-amber-200',
  IN_PROGRESS: 'bg-sky-50 text-sky-700 ring-sky-200',
  ISSUED: 'bg-blue-50 text-blue-700 ring-blue-200',
  OPEN: 'bg-blue-50 text-blue-700 ring-blue-200',
  PENDING: 'bg-amber-50 text-amber-800 ring-amber-200',
  UNPAID: 'bg-slate-100 text-slate-700 ring-slate-200',
  DRAFT: 'bg-slate-100 text-slate-600 ring-slate-200',
  OVERDUE: 'bg-rose-50 text-rose-700 ring-rose-200',
  CANCELLED: 'bg-rose-50 text-rose-700 ring-rose-200',
  SUSPENDED: 'bg-rose-50 text-rose-700 ring-rose-200',
  FAILED: 'bg-rose-50 text-rose-700 ring-rose-200',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-200',
  ESCALATED: 'bg-orange-50 text-[#FF6A2B] ring-orange-200',
  URGENT: 'bg-rose-50 text-rose-700 ring-rose-200',
  HIGH: 'bg-orange-50 text-orange-700 ring-orange-200',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-200',
  LOW: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const key = status.toUpperCase();
  const cls = BADGE_STYLES[key] || 'bg-slate-100 text-slate-700 ring-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ring-1 ring-inset ${cls}`}
    >
      {label || status.replace(/_/g, ' ')}
    </span>
  );
}

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  accent = 'navy',
}: {
  title: string;
  value: React.ReactNode;
  subtitle?: string;
  icon?: React.ReactNode;
  accent?: 'navy' | 'orange' | 'blue' | 'emerald' | 'rose';
}) {
  const barColors = {
    navy: 'bg-[#0D1A33]',
    orange: 'bg-[#FF6A2B]',
    blue: 'bg-[#8FB4E3]',
    emerald: 'bg-emerald-500',
    rose: 'bg-rose-500',
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:shadow-md">
      <div className={`absolute inset-x-0 top-0 h-1 ${barColors[accent]}`} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</p>
          <div className="mt-2 font-display text-2xl font-bold text-[#0D1A33] tabular-nums">
            {value}
          </div>
          {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {icon && (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-[#0D1A33] ring-1 ring-slate-200/70">
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#8FB4E3]/20 text-[#0D1A33]">
          {icon}
        </div>
      )}
      <h3 className="text-base font-bold text-[#0D1A33]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadingPanel({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#8FB4E3]/40 border-t-[#FF6A2B]" />
      <p className="mt-3 text-sm font-medium text-slate-500">{label}</p>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/55 p-4 backdrop-blur-xs">
      <div className={`w-full ${maxWidth} rounded-2xl border border-slate-200 bg-white shadow-2xl`}>
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0D1A33]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[82vh] overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function PaginationBar({
  page,
  totalPages,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (next: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
      <span>
        Showing page <strong className="text-[#0D1A33]">{page}</strong> of{' '}
        <strong className="text-[#0D1A33]">{totalPages}</strong> ({total} records)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
