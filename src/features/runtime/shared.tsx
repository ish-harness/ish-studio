import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';

/** Extract a readable message from an unknown thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'Something went wrong.';
}

/** Inline error banner with an optional retry action. */
export function QueryError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      className="flex flex-col items-start gap-3 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-xs text-bad sm:flex-row sm:items-center sm:justify-between"
      role="alert"
    >
      <span className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="break-words leading-relaxed">{message}</span>
      </span>
      {onRetry && (
        <Button variant="secondary" size="xs" onClick={onRetry} className="shrink-0">
          <RefreshCw className="h-3 w-3" /> Retry
        </Button>
      )}
    </div>
  );
}

/** Small inline error message for forms and dialogs. */
export function InlineError({ message }: { message: string }) {
  return (
    <p className="break-words rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs leading-relaxed text-bad" role="alert">
      {message}
    </p>
  );
}

/** Centered spinner block for query loading states. */
export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center rounded-xl border border-line bg-surface py-14">
      <Spinner label={label} />
    </div>
  );
}

/** Label/value pair used in summary strips. */
export function MetaItem({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-3">{label}</dt>
      <dd className="mt-0.5 break-words text-[12.5px] text-fg-2">{children}</dd>
    </div>
  );
}

/** Shorten a long hash or id while keeping both ends visible. */
export function shortHash(value?: string | null, head = 10, tail = 6): string {
  if (!value) return '—';
  if (tail <= 0) return value.length <= head ? value : `${value.slice(0, head)}…`;
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}
