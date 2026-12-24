import { Columns3, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { decide } from '../../api/decide';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CopyButton } from '../../components/ui/CopyButton';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { Markdown } from '../../components/ui/Markdown';
import { Spinner } from '../../components/ui/Spinner';
import { formatCost, formatMs, formatTokens } from '../../lib/format';
import { uid } from '../../lib/id';
import { renderTemplate } from '../../lib/template';

const PROVIDERS = [
  { value: 'mock', label: 'Local mock' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'custom', label: 'OpenAI-compatible' },
];

const SAMPLE_INPUT =
  'A customer writes: "My order #58231 arrived with a cracked screen. Can I get a replacement?" Write a short support reply.';

interface VariantDraft {
  id: string;
  name: string;
  provider: string;
  model: string;
  temperature: string;
  systemPrompt: string;
  template: string;
}

interface VariantResult {
  status: 'idle' | 'running' | 'done' | 'error';
  output: string;
  latencyMs?: number;
  tokens?: number;
  costUsd?: number;
  error?: string;
}

const LETTERS = 'ABCDEFGH';

function makeVariant(index: number): VariantDraft {
  return {
    id: uid('var'),
    name: `Variant ${LETTERS[index] ?? index + 1}`,
    provider: 'mock',
    model: '',
    temperature: index === 0 ? '0.2' : '0.7',
    systemPrompt: '',
    template: '{input}',
  };
}

export function ComparePanel() {
  const [variants, setVariants] = useState<VariantDraft[]>(() => [
    { ...makeVariant(0), systemPrompt: 'You are a precise, helpful support assistant. Reply in two short paragraphs at most.' },
    makeVariant(1),
  ]);
  const [input, setInput] = useState('');
  const [results, setResults] = useState<Record<string, VariantResult>>({});
  const [running, setRunning] = useState(false);

  const updateVariant = (id: string, patch: Partial<VariantDraft>) => {
    setVariants((prev) => prev.map((variant) => (variant.id === id ? { ...variant, ...patch } : variant)));
  };

  const addVariant = () => {
    setVariants((prev) => (prev.length >= 4 ? prev : [...prev, makeVariant(prev.length)]));
  };

  const removeVariant = (id: string) => {
    setVariants((prev) => (prev.length <= 2 ? prev : prev.filter((variant) => variant.id !== id)));
    setResults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const runAll = async () => {
    const text = input.trim();
    if (!text || running) return;
    setRunning(true);
    setResults(Object.fromEntries(variants.map((variant) => [variant.id, { status: 'running', output: '' } as VariantResult])));
    await Promise.all(
      variants.map(async (variant) => {
        try {
          const content = renderTemplate(variant.template.trim() || '{input}', { input: text });
          const messages = [
            ...(variant.systemPrompt.trim() ? [{ role: 'system', content: variant.systemPrompt.trim() }] : []),
            { role: 'user', content },
          ];
          const temperature = Number(variant.temperature);
          const result = await decide({
            messages,
            provider: variant.provider,
            model: variant.model.trim() || undefined,
            temperature: variant.temperature !== '' && Number.isFinite(temperature) ? temperature : undefined,
          });
          const tokens = result.totalTokens ?? ((result.promptTokens ?? 0) + (result.completionTokens ?? 0) || undefined);
          setResults((prev) => ({
            ...prev,
            [variant.id]: {
              status: 'done',
              output: result.text,
              latencyMs: result.latencyMs,
              tokens,
              costUsd: result.costUsd,
            },
          }));
        } catch (err) {
          setResults((prev) => ({
            ...prev,
            [variant.id]: {
              status: 'error',
              output: '',
              error: err instanceof Error ? err.message : String(err),
            },
          }));
        }
      }),
    );
    setRunning(false);
  };

  const gridClass =
    variants.length >= 4
      ? 'md:grid-cols-2 2xl:grid-cols-4'
      : variants.length === 3
        ? 'md:grid-cols-2 xl:grid-cols-3'
        : 'md:grid-cols-2';

  return (
    <div className="min-w-0 space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Shared input" htmlFor="compare-input" className="min-w-0 flex-1 basis-full sm:basis-[320px]">
            <Textarea
              id="compare-input"
              rows={3}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Write the user message that every variant receives…"
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void runAll();
                }
              }}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setInput(SAMPLE_INPUT)}>
              Use sample input
            </Button>
            <Button variant="primary" onClick={() => void runAll()} disabled={running || !input.trim()}>
              <Play className="h-3.5 w-3.5" /> {running ? 'Running…' : 'Run all variants'}
            </Button>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-fg-3">
          ⌘/Ctrl + Enter runs every variant. Each variant calls <code className="font-mono text-fg-2">POST /api/decide</code> on ish-server with its own
          provider, model, and parameters. Use <code className="font-mono text-fg-2">{'{input}'}</code> inside a prompt template to inject the shared input.
        </p>
      </Card>

      <div className={`grid min-w-0 gap-3 ${gridClass}`}>
        {variants.map((variant, index) => {
          const result = results[variant.id];
          const status = result?.status ?? 'idle';
          return (
            <Card key={variant.id} className="flex min-w-0 flex-col gap-2.5 p-3">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-[11px] font-semibold text-accent">
                  {LETTERS[index] ?? index + 1}
                </span>
                <Input
                  value={variant.name}
                  onChange={(event) => updateVariant(variant.id, { name: event.target.value })}
                  aria-label={`Variant ${index + 1} name`}
                  placeholder="Variant name"
                  className="h-8 font-medium"
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${variant.name || `variant ${index + 1}`}`}
                  title="Remove variant"
                  disabled={variants.length <= 2}
                  onClick={() => removeVariant(variant.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Provider" htmlFor={`compare-provider-${variant.id}`}>
                  <Select
                    id={`compare-provider-${variant.id}`}
                    value={variant.provider}
                    onChange={(event) => updateVariant(variant.id, { provider: event.target.value })}
                    className="w-full"
                  >
                    {PROVIDERS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Model" htmlFor={`compare-model-${variant.id}`}>
                  <Input
                    id={`compare-model-${variant.id}`}
                    value={variant.model}
                    onChange={(event) => updateVariant(variant.id, { model: event.target.value })}
                    placeholder="Provider default"
                  />
                </Field>
              </div>

              <Field label="Temperature" htmlFor={`compare-temp-${variant.id}`}>
                <Input
                  id={`compare-temp-${variant.id}`}
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={variant.temperature}
                  onChange={(event) => updateVariant(variant.id, { temperature: event.target.value })}
                />
              </Field>

              <Field label="System prompt" htmlFor={`compare-system-${variant.id}`}>
                <Textarea
                  id={`compare-system-${variant.id}`}
                  rows={2}
                  value={variant.systemPrompt}
                  onChange={(event) => updateVariant(variant.id, { systemPrompt: event.target.value })}
                  placeholder="Optional instructions"
                />
              </Field>

              <Field label="Prompt template" htmlFor={`compare-template-${variant.id}`}>
                <Textarea
                  id={`compare-template-${variant.id}`}
                  rows={2}
                  value={variant.template}
                  onChange={(event) => updateVariant(variant.id, { template: event.target.value })}
                  placeholder="{input}"
                  className="font-mono text-[12px]"
                />
              </Field>

              <div className="mt-1 min-h-[92px] flex-1 border-t border-line pt-2.5">
                {status === 'idle' && <p className="text-xs leading-relaxed text-fg-3">Output appears here after you run all variants.</p>}
                {status === 'running' && <Spinner label="Running…" />}
                {status === 'error' && (
                  <p className="rounded-lg border border-bad/30 bg-bad-soft px-2.5 py-2 text-xs leading-relaxed text-bad" role="alert">
                    {result?.error ?? 'Variant failed'}
                  </p>
                )}
                {status === 'done' && (
                  <>
                    <Markdown>{result?.output || '*(empty response)*'}</Markdown>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">{formatMs(result?.latencyMs)}</Badge>
                      {result?.tokens != null && <Badge tone="info">{formatTokens(result.tokens)} tokens</Badge>}
                      {result?.costUsd != null && <Badge tone="violet">{formatCost(result.costUsd)}</Badge>}
                      <span className="flex-1" />
                      <CopyButton text={result?.output ?? ''} iconOnly label="Copy output" />
                    </div>
                  </>
                )}
              </div>
            </Card>
          );
        })}
        {variants.length === 0 && (
          <Card className="flex flex-col items-center gap-2 p-8 text-center">
            <Columns3 className="h-5 w-5 text-fg-3" />
            <p className="text-xs text-fg-3">No variants configured.</p>
          </Card>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={addVariant} disabled={variants.length >= 4}>
          <Plus className="h-3.5 w-3.5" /> Add variant
        </Button>
        <span className="text-[11px] text-fg-3">
          {variants.length} of 4 variants · compare prompts, providers, models, or temperatures side by side.
        </span>
      </div>
    </div>
  );
}
