import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger' | 'subtle' | 'danger-ghost';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm';

const base =
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45 focus-visible:ring-offset-1 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg shadow-sm hover:bg-accent-hover',
  secondary: 'border border-line bg-surface text-fg shadow-sm hover:border-line-strong hover:bg-surface-2',
  ghost: 'text-fg-2 hover:bg-surface-3 hover:text-fg',
  outline: 'border border-line-strong bg-transparent text-fg hover:bg-surface-2',
  danger: 'bg-bad text-white shadow-sm hover:bg-bad/90',
  'danger-ghost': 'text-bad hover:bg-bad-soft',
  subtle: 'bg-accent-soft text-accent hover:bg-accent/15',
};

const sizes: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-[11.5px]',
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-3.5 text-[13px]',
  icon: 'h-8 w-8',
  'icon-sm': 'h-7 w-7',
};

export function buttonClasses(options: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}): string {
  const { variant = 'secondary', size = 'sm', className } = options;
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'sm', className, type = 'button', ...props },
  ref,
) {
  return <button ref={ref} type={type} className={buttonClasses({ variant, size, className })} {...props} />;
});
