import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { cn } from '../../lib/cn';
import { Button, type ButtonProps } from './Button';

export interface CopyButtonProps extends Omit<ButtonProps, 'onClick' | 'children'> {
  text: string | (() => string);
  label?: string;
  iconOnly?: boolean;
  showToast?: boolean;
}

export function CopyButton({ text, label = 'Copy', iconOnly, showToast = false, className, size = 'sm', variant = 'ghost', ...rest }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handle = async () => {
    const value = typeof text === 'function' ? text() : text;
    const ok = await copyText(value);
    setCopied(ok);
    if (showToast || !ok) {
      const { toast } = await import('../../app/store');
      if (ok) toast('Copied to clipboard');
      else toast('Could not copy automatically', { description: 'Select the text and copy it manually.', tone: 'error' });
    }
  };

  if (iconOnly) {
    return (
      <Button
        {...rest}
        size={size === 'xs' ? 'icon-sm' : size === 'md' ? 'icon' : 'icon-sm'}
        variant={variant}
        aria-label={copied ? 'Copied' : label}
        title={copied ? 'Copied' : label}
        onClick={handle}
        className={cn('shrink-0', className)}
      >
        {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
      </Button>
    );
  }

  return (
    <Button {...rest} size={size} variant={variant} onClick={handle} className={cn('shrink-0', className)}>
      {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : label}
    </Button>
  );
}
