import ReactMarkdown from 'react-markdown';
import { cn } from '../../lib/cn';

/** Render assistant text and notes as clean markdown. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn('md', className)}>
      <ReactMarkdown>{children ?? ''}</ReactMarkdown>
    </div>
  );
}
