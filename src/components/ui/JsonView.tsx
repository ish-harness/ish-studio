import { useMemo, type ReactNode } from 'react';
import { prettyJson } from '../../lib/format';
import { cn } from '../../lib/cn';

/** Tokenize JSON text into colored spans. */
export function highlightJson(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;
  let last = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    if (match[1] !== undefined) {
      if (match[2]) {
        out.push(
          <span key={key++} className="text-accent">
            {match[1]}
          </span>,
        );
        out.push(match[2]);
      } else {
        out.push(
          <span key={key++} className="text-ok">
            {match[1]}
          </span>,
        );
      }
    } else if (match[3] !== undefined) {
      out.push(
        <span key={key++} className="text-violet">
          {match[3]}
        </span>,
      );
    } else {
      out.push(
        <span key={key++} className="text-info">
          {match[0]}
        </span>,
      );
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export interface JsonViewProps {
  value: unknown;
  maxHeight?: string;
  className?: string;
  emptyLabel?: string;
}

export function JsonView({ value, maxHeight = '360px', className, emptyLabel = '—' }: JsonViewProps) {
  const text = useMemo(() => {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'string') {
      try {
        return JSON.stringify(JSON.parse(value), null, 2);
      } catch {
        return value;
      }
    }
    return prettyJson(value);
  }, [value]);

  if (!text) {
    return <p className={cn('text-xs text-fg-3', className)}>{emptyLabel}</p>;
  }
  return (
    <pre
      className={cn(
        'overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 font-mono text-[11.5px] leading-relaxed text-fg-2',
        className,
      )}
      style={{ maxHeight }}
      tabIndex={0}
    >
      <code>{highlightJson(text)}</code>
    </pre>
  );
}
