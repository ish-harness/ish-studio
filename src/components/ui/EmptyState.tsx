import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}

export function EmptyState({ icon, title, description, action, className, compact }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong/80 bg-surface-2/40 px-6 text-center',
        compact ? 'py-6' : 'py-12',
        className,
      )}
    >
      {icon && (
        <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-fg-3 shadow-card">
          {icon}
        </span>
      )}
      <h3 className="text-[13.5px] font-semibold text-fg">{title}</h3>
      {description && <p className="max-w-md text-xs leading-relaxed text-fg-3">{description}</p>}
      {action && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
