import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { dismissToast, getToasts, subscribeToasts, type ToastTone } from '../../app/store';
import { cn } from '../../lib/cn';

const toneStyles: Record<ToastTone, string> = {
  info: 'text-info',
  success: 'text-ok',
  error: 'text-bad',
};

const ToneIcon = ({ tone }: { tone: ToastTone }) => {
  if (tone === 'success') return <CheckCircle2 className="h-4 w-4" />;
  if (tone === 'error') return <XCircle className="h-4 w-4" />;
  return <Info className="h-4 w-4" />;
};

export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[140] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" role="status">
      {items.map((item) => (
        <div
          key={item.id}
          className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-surface p-3 shadow-pop animate-pop-in"
        >
          <span className={cn('mt-0.5 shrink-0', toneStyles[item.tone])} aria-hidden="true">
            <ToneIcon tone={item.tone} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium leading-snug text-fg">{item.title}</p>
            {item.description && <p className="mt-0.5 break-words text-[11.5px] leading-snug text-fg-3">{item.description}</p>}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => dismissToast(item.id)}
            className="rounded p-0.5 text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
