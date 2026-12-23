import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import type { Extension } from '@codemirror/state';
import { useTheme } from '../../app/store';
import { cn } from '../../lib/cn';

export type CodeLanguage = 'json' | 'javascript' | 'markdown' | 'text';

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: CodeLanguage;
  readOnly?: boolean;
  height?: string;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

const extensionsFor: Record<CodeLanguage, () => Extension[]> = {
  json: () => [json()],
  javascript: () => [javascript()],
  markdown: () => [markdown()],
  text: () => [],
};

/** CodeMirror 6 wrapper with Studio themes. */
export function CodeEditor({ value, onChange, language = 'json', readOnly, height = '220px', placeholder, className, ariaLabel }: CodeEditorProps) {
  const { theme } = useTheme();
  return (
    <div
      className={cn('overflow-hidden rounded-lg border border-line bg-surface-2 text-[12px] focus-within:border-accent', className)}
      aria-label={ariaLabel}
    >
      <CodeMirror
        value={value}
        height={height}
        theme={theme === 'dark' ? oneDark : 'light'}
        extensions={extensionsFor[language]()}
        onChange={(next) => onChange?.(next)}
        readOnly={readOnly}
        editable={!readOnly}
        placeholder={placeholder}
        basicSetup={{
          lineNumbers: true,
          foldGutter: false,
          highlightActiveLine: false,
          highlightActiveLineGutter: false,
          autocompletion: false,
          bracketMatching: true,
          closeBrackets: true,
          highlightSelectionMatches: false,
        }}
      />
    </div>
  );
}
