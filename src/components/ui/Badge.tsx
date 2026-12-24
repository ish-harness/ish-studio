import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type BadgeTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info' | 'violet' | 'outline';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-3 text-fg-2',
  accent: 'bg-accent-soft text-accent',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
  violet: 'bg-violet-soft text-violet',
  outline: 'border border-line bg-transparent text-fg-2',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  children?: ReactNode;
}

export function Badge({ tone = 'neutral', dot = false, className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4',
        tones[tone],
        className,
      )}
      {...props}
    >
      {dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function statusTone(status?: string | null): BadgeTone {
  const value = String(status ?? '').toLowerCase();
  if (['completed', 'passed', 'success', 'ok', 'approved', 'resolved', 'reconciled', 'healthy'].includes(value)) return 'ok';
  if (['failed', 'error', 'rejected', 'cancelled', 'canceled', 'unhealthy'].includes(value)) return 'bad';
  if (['running', 'pending', 'queued', 'in_flight', 'in-progress', 'processing', 'manualreconciliationrequired', 'uncertain', 'warning'].includes(value)) return 'warn';
  return 'neutral';
}

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  const label = status ? String(status).replace(/_/g, ' ') : 'unknown';
  return (
    <Badge tone={statusTone(status)} dot className={className}>
      {label}
    </Badge>
  );
}

const runTypeTones: Record<string, string> = {
  agent_run: 'bg-accent-soft text-accent',
  agent: 'bg-accent-soft text-accent',
  subagent: 'bg-violet-soft text-violet',
  model: 'bg-info-soft text-info',
  llm: 'bg-info-soft text-info',
  generation: 'bg-info-soft text-info',
  tool: 'bg-warn-soft text-warn',
  retriever: 'bg-ok-soft text-ok',
  guardrail: 'bg-bad-soft text-bad',
  chain: 'bg-surface-3 text-fg-2',
};

export function RunTypeBadge({ type }: { type?: string | null }) {
  const key = String(type ?? 'span').toLowerCase();
  const tone = runTypeTones[key] ?? 'bg-surface-3 text-fg-2';
  return (
    <span className={cn('inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-medium leading-4', tone)}>
      {type || 'span'}
    </span>
  );
}
