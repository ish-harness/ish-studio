import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Card } from './Card';

export interface MetricDelta {
  value: string;
  direction?: 'up' | 'down' | 'flat';
  /** Whether this direction is good (green) or bad (red). */
  good?: boolean;
}

export interface MetricCardProps {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  delta?: MetricDelta;
  className?: string;
}

export function MetricCard({ label, value, hint, icon, delta, className }: MetricCardProps) {
  const direction = delta?.direction ?? 'flat';
  const deltaTone = delta ? (delta.good == null ? 'text-fg-3' : delta.good ? 'text-ok' : 'text-bad') : '';
  return (
    <Card className={cn('p-4', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-fg-3">{label}</span>
        {icon && <span className="shrink-0 text-fg-3">{icon}</span>}
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[22px] font-semibold leading-tight tracking-tight text-fg">{value}</span>
        {delta && (
          <span className={cn('inline-flex items-center gap-0.5 text-[11.5px] font-medium', deltaTone)}>
            {direction === 'up' ? <ArrowUpRight className="h-3.5 w-3.5" /> : direction === 'down' ? <ArrowDownRight className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
            {delta.value}
          </span>
        )}
      </div>
      {hint && <p className="mt-1 text-[11.5px] leading-snug text-fg-3">{hint}</p>}
    </Card>
  );
}
