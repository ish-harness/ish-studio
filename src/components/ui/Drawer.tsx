import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './Button';

const WIDTH_KEY = 'ish.drawer.width';
const MIN_WIDTH = 440;
const MAX_WIDTH = 1280;

function readWidth(fallback: number): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH) return Math.min(raw, MAX_WIDTH);
  } catch {
    // ignore
  }
  return fallback;
}

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  headerExtra?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  resizable?: boolean;
  defaultWidth?: number;
  className?: string;
}

/** Right-side slide-over panel that keeps the page context visible. */
export function Drawer({ open, onOpenChange, title, description, headerExtra, children, footer, resizable = true, defaultWidth = 760, className }: DrawerProps) {
  const [width, setWidth] = useState(() => readWidth(defaultWidth));
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);

  const onPointerMove = useCallback((event: PointerEvent) => {
    const state = dragState.current;
    if (!state) return;
    const maxWidth = typeof window !== 'undefined' ? window.innerWidth * 0.94 : MAX_WIDTH;
    const next = Math.min(Math.max(state.startWidth + (state.startX - event.clientX), MIN_WIDTH), Math.min(MAX_WIDTH, maxWidth));
    setWidth(next);
  }, []);

  const onPointerUp = useCallback(() => {
    dragState.current = null;
    setWidth((current) => {
      try {
        localStorage.setItem(WIDTH_KEY, String(Math.round(current)));
      } catch {
        // ignore
      }
      return current;
    });
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
  }, [onPointerMove]);

  useEffect(
    () => () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    },
    [onPointerMove, onPointerUp],
  );

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!resizable) return;
    event.preventDefault();
    dragState.current = { startX: event.clientX, startWidth: width };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          style={{ '--drawer-w': `${Math.round(width)}px` } as CSSProperties}
          className={cn(
            'fixed right-0 top-0 z-50 flex h-full w-full flex-col border-l border-line bg-surface shadow-drawer focus:outline-none sm:w-[var(--drawer-w)] sm:min-w-[440px] sm:max-w-[94vw] data-[state=open]:animate-slide-in-right',
            className,
          )}
        >
          {resizable && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector"
              onPointerDown={startDrag}
              className="absolute inset-y-0 left-0 hidden w-1.5 cursor-col-resize bg-transparent transition-colors hover:bg-accent/30 sm:block"
            />
          )}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate text-[14px] font-semibold text-fg">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description className={cn('mt-0.5 truncate text-xs text-fg-3', !description && 'sr-only')}>
                {description ?? 'Details panel'}
              </DialogPrimitive.Description>
            </div>
            {headerExtra && <div className="flex shrink-0 items-center gap-1.5">{headerExtra}</div>}
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close panel">
                <X className="h-4 w-4" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">{children}</div>
          {footer && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line bg-surface-2/60 px-4 py-3 sm:px-5">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
