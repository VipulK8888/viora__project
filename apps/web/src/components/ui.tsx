import React, { useEffect, useId, useRef } from 'react';
import { formatINR } from '@viora/shared';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export function Money({
  value,
  className = '',
}: {
  value: number | string | null | undefined;
  className?: string;
}) {
  return <span className={`tabular-nums font-medium ${className}`}>{formatINR(value ?? 0)}</span>;
}

const BADGE_CONFIG: Record<
  string,
  { bg: string; text: string; border: string; dot: string }
> = {
  // Green / Success
  PAID: {
    bg: 'bg-emerald-50/90',
    text: 'text-emerald-700',
    border: 'border-emerald-200/90',
    dot: 'bg-emerald-500',
  },
  ACTIVE: {
    bg: 'bg-emerald-50/90',
    text: 'text-emerald-700',
    border: 'border-emerald-200/90',
    dot: 'bg-emerald-500',
  },
  COMPLETED: {
    bg: 'bg-emerald-50/90',
    text: 'text-emerald-700',
    border: 'border-emerald-200/90',
    dot: 'bg-emerald-500',
  },
  APPROVED: {
    bg: 'bg-emerald-50/90',
    text: 'text-emerald-700',
    border: 'border-emerald-200/90',
    dot: 'bg-emerald-500',
  },
  RESOLVED: {
    bg: 'bg-emerald-50/90',
    text: 'text-emerald-700',
    border: 'border-emerald-200/90',
    dot: 'bg-emerald-500',
  },

  // Sky / Blue
  ISSUED: {
    bg: 'bg-sky-50/90',
    text: 'text-sky-700',
    border: 'border-sky-200/90',
    dot: 'bg-sky-500',
  },
  OPEN: {
    bg: 'bg-sky-50/90',
    text: 'text-sky-700',
    border: 'border-sky-200/90',
    dot: 'bg-sky-500',
  },
  IN_PROGRESS: {
    bg: 'bg-sky-50/90',
    text: 'text-sky-700',
    border: 'border-sky-200/90',
    dot: 'bg-sky-500',
  },

  // Amber / Warning
  PARTIAL: {
    bg: 'bg-amber-50/90',
    text: 'text-amber-800',
    border: 'border-amber-200/90',
    dot: 'bg-amber-500',
  },
  PENDING: {
    bg: 'bg-amber-50/90',
    text: 'text-amber-800',
    border: 'border-amber-200/90',
    dot: 'bg-amber-500',
  },
  MEDIUM: {
    bg: 'bg-amber-50/90',
    text: 'text-amber-800',
    border: 'border-amber-200/90',
    dot: 'bg-amber-500',
  },

  // Orange
  ESCALATED: {
    bg: 'bg-orange-50/90',
    text: 'text-[#e5581c]',
    border: 'border-orange-200/90',
    dot: 'bg-[#FF6A2B]',
  },
  HIGH: {
    bg: 'bg-orange-50/90',
    text: 'text-orange-800',
    border: 'border-orange-200/90',
    dot: 'bg-[#FF6A2B]',
  },

  // Rose / Error
  OVERDUE: {
    bg: 'bg-rose-50/90',
    text: 'text-rose-700',
    border: 'border-rose-200/90',
    dot: 'bg-rose-500',
  },
  CANCELLED: {
    bg: 'bg-rose-50/90',
    text: 'text-rose-700',
    border: 'border-rose-200/90',
    dot: 'bg-rose-500',
  },
  SUSPENDED: {
    bg: 'bg-rose-50/90',
    text: 'text-rose-700',
    border: 'border-rose-200/90',
    dot: 'bg-rose-500',
  },
  FAILED: {
    bg: 'bg-rose-50/90',
    text: 'text-rose-700',
    border: 'border-rose-200/90',
    dot: 'bg-rose-500',
  },
  REJECTED: {
    bg: 'bg-rose-50/90',
    text: 'text-rose-700',
    border: 'border-rose-200/90',
    dot: 'bg-rose-500',
  },
  URGENT: {
    bg: 'bg-rose-50/90',
    text: 'text-rose-700',
    border: 'border-rose-200/90',
    dot: 'bg-rose-500',
  },

  // Neutral / Slate
  UNPAID: {
    bg: 'bg-slate-100/90',
    text: 'text-slate-700',
    border: 'border-slate-200/90',
    dot: 'bg-slate-400',
  },
  DRAFT: {
    bg: 'bg-slate-100/90',
    text: 'text-slate-700',
    border: 'border-slate-200/90',
    dot: 'bg-slate-400',
  },
  LOW: {
    bg: 'bg-slate-100/90',
    text: 'text-slate-600',
    border: 'border-slate-200/90',
    dot: 'bg-slate-400',
  },
};

export function StatusBadge({
  status,
  label,
  showDot = true,
}: {
  status: string;
  label?: string;
  showDot?: boolean;
}) {
  const key = status?.toUpperCase() || 'DRAFT';
  const cfg = BADGE_CONFIG[key] || {
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-200',
    dot: 'bg-slate-400',
  };
  const formattedLabel =
    label || status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium tracking-tight shadow-2xs transition-colors ${cfg.bg} ${cfg.text} ${cfg.border}`}
    >
      {showDot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} />}
      <span>{formattedLabel}</span>
    </span>
  );
}

const ACCENT_BAR: Record<string, string> = {
  orange: 'before:bg-[#FF6A2B]',
  navy: 'before:bg-[#0D1A33]',
  emerald: 'before:bg-emerald-500',
  rose: 'before:bg-rose-500',
  blue: 'before:bg-blue-600',
};

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  accent,
}: {
  title: string;
  value: React.ReactNode;
  subtitle?: string;
  icon?: React.ReactNode;
  accent?: 'navy' | 'orange' | 'blue' | 'emerald' | 'rose';
}) {
  const accentCls = accent
    ? `relative overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-0.5 ${ACCENT_BAR[accent] || ''}`
    : '';

  return (
    <motion.div
      whileHover={{ y: -2 }}
      transition={{ type: 'spring', stiffness: 400, damping: 25 }}
      className={`rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs transition-shadow duration-200 hover:border-slate-300 hover:shadow-md ${accentCls}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{title}</p>
          <div className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0D1A33] tabular-nums">
            {value}
          </div>
          {subtitle && <p className="mt-1.5 truncate text-xs font-normal text-slate-500">{subtitle}</p>}
        </div>
        {icon && (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200/70 bg-slate-50/80 text-[#0D1A33] shadow-2xs">
            {icon}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-md bg-slate-200/80 ${className}`}
      aria-hidden="true"
    />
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
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center shadow-2xs">
      {icon && (
        <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 text-[#0D1A33] shadow-2xs">
          {icon}
        </div>
      )}
      <h3 className="font-display text-sm font-semibold text-[#0D1A33]">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingPanel({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200/80 bg-white py-14 shadow-2xs">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-[#0D1A33]" />
      <p className="mt-3.5 text-xs font-medium text-slate-500">{label}</p>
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
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const raf = requestAnimationFrame(() => {
      const container = dialogRef.current;
      if (!container) return;
      const focusables = container.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length > 0) {
        focusables[0]!.focus();
      } else {
        container.focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const container = dialogRef.current;
      if (!container) return;
      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', bounce: 0.12, duration: 0.26 }}
            className={`relative w-full ${maxWidth} rounded-xl border border-slate-200 bg-white shadow-xl`}
          >
            <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h3 id={titleId} className="font-display text-base font-semibold text-[#0D1A33]">
                  {title}
                </h3>
                {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A2B]"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[82vh] overflow-y-auto px-6 py-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search...',
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative min-w-60 flex-1">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
      <input
        type="text"
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
      />
    </div>
  );
}

export function PageEnter({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={className}
    >
      {children}
    </motion.div>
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
        Showing page <strong className="font-semibold text-[#0D1A33]">{page}</strong> of{' '}
        <strong className="font-semibold text-[#0D1A33]">{totalPages}</strong> ({total} records)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A2B] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A2B] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
 * shadcn-inspired Primitive Card Components
 * ───────────────────────────────────────────────────────────── */
export function Card({
  className = '',
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white shadow-xs ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className = '',
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`p-5 sm:p-6 ${className}`} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({
  className = '',
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={`font-display text-base font-semibold text-[#0D1A33] ${className}`}
      {...props}
    >
      {children}
    </h3>
  );
}

export function CardDescription({
  className = '',
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={`mt-0.5 text-xs text-slate-500 ${className}`} {...props}>
      {children}
    </p>
  );
}

export function CardContent({
  className = '',
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`p-5 pt-0 sm:p-6 sm:pt-0 ${className}`} {...props}>
      {children}
    </div>
  );
}
