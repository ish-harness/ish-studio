import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-fg-3" role="status">
      <Loader2 className={cn('h-3.5 w-3.5 animate-spin', className)} aria-hidden="true" />
      {label}
    </span>
  );
}
