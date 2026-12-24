import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownTrigger = DropdownPrimitive.Trigger;
export const DropdownGroup = DropdownPrimitive.Group;

export function DropdownContent({
  className,
  children,
  align = 'end',
  sideOffset = 6,
}: {
  className?: string;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
}) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-[70] min-w-[180px] overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-pop focus:outline-none data-[state=open]:animate-pop-in',
          className,
        )}
      >
        {children}
      </DropdownPrimitive.Content>
    </DropdownPrimitive.Portal>
  );
}

export function DropdownItem({
  className,
  destructive,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof DropdownPrimitive.Item> & { destructive?: boolean }) {
  return (
    <DropdownPrimitive.Item
      className={cn(
        'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] text-fg-2 outline-none transition-colors data-[highlighted]:bg-surface-3 data-[highlighted]:text-fg data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        destructive && 'text-bad data-[highlighted]:bg-bad-soft data-[highlighted]:text-bad',
        className,
      )}
      {...props}
    >
      {children}
    </DropdownPrimitive.Item>
  );
}

export function DropdownLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <DropdownPrimitive.Label className={cn('px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-fg-3', className)}>
      {children}
    </DropdownPrimitive.Label>
  );
}

export function DropdownSeparator({ className }: { className?: string }) {
  return <DropdownPrimitive.Separator className={cn('my-1 h-px bg-line', className)} />;
}
