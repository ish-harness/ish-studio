import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { SpanNode, TraceDetail } from '../../api/types';
import { Card } from '../../components/ui/Card';
import { CopyButton } from '../../components/ui/CopyButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { JsonView } from '../../components/ui/JsonView';
import { Markdown } from '../../components/ui/Markdown';
import { RunTypeBadge } from '../../components/ui/Badge';
import { Segmented } from '../../components/ui/Segmented';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import { cn } from '../../lib/cn';
import { formatCost, formatDateTime, formatMs, formatTokens } from '../../lib/format';
import {
  flattenSpans,
  isSpanFailed,
  rollupUsage,
  spanBarClass,
  spanKey,
  spanUsage,
  totalDurationMs,
  traceSpansOf,
} from './spanUtils';

type SpanFilter = 'all' | 'errors' | 'model' | 'tools';

function spanMatchesFilter(span: SpanNode, filter: SpanFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'errors') return isSpanFailed(span);
  const type = String(span.entity_type ?? '').toLowerCase();
  if (filter === 'model') return ['model', 'llm', 'generation'].includes(type);
  return ['tool', 'retriever'].includes(type);
}

function subtreeMatches(span: SpanNode, filter: SpanFilter): boolean {
  return spanMatchesFilter(span, filter) || (span.children ?? []).some((child) => subtreeMatches(child, filter));
}

function findSpan(spans: SpanNode[], key: string): SpanNode | undefined {
  for (const span of spans) {
    if (spanKey(span) === key) return span;
    if (span.children?.length) {
      const found = findSpan(span.children, key);
      if (found) return found;
    }
  }
  return undefined;
}

/** Render an input/output payload: JSON objects become JsonView, text becomes markdown. */
export function PrettyValue({ value, emptyLabel = 'Not recorded' }: { value: unknown; emptyLabel?: string }) {
  if (value === undefined || value === null || value === '') {
    return <p className="text-xs text-fg-3">{emptyLabel}</p>;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') return <JsonView value={parsed} maxHeight="300px" />;
      } catch {
        // plain text that happens to start with a bracket
      }
    }
    return (
      <div className="rounded-lg border border-line bg-surface-2 p-3">
        <Markdown>{value}</Markdown>
      </div>
    );
  }
  if (typeof value === 'object') return <JsonView value={value} maxHeight="300px" />;
  return <p className="break-words font-mono text-xs text-fg-2">{String(value)}</p>;
}

interface SpanNodeRowProps {
  span: SpanNode;
  depth: number;
  total: number;
  filter: SpanFilter;
  traceFailed: boolean;
  selectedKey: string;
  onSelect: (key: string) => void;
}

function SpanNodeRow({ span, depth, total, filter, traceFailed, selectedKey, onSelect }: SpanNodeRowProps) {
  const [open, setOpen] = useState(depth < 3);
  if (!subtreeMatches(span, filter)) return null;

  const key = spanKey(span);
  const children = span.children ?? [];
  const failed = isSpanFailed(span) || (depth === 0 && traceFailed);
  const own = spanUsage(span);
  const rollup = rollupUsage(span);
  const start = Math.max(0, span.start_offset_ms ?? 0);
  const duration = Math.max(0, span.duration_ms ?? 0);
  const left = Math.max(0, Math.min(100, (start / total) * 100));
  const width = Math.max(0.8, Math.min(100 - left, (duration / total) * 100));
  const selected = selectedKey === key;
  const rollupDiffers = rollup.tokens !== own.tokens || Math.abs(rollup.cost - own.cost) > 1e-9;

  return (
    <div>
      <div className={cn('rounded-lg transition-colors', selected ? 'bg-accent-soft' : 'hover:bg-surface')} style={{ paddingLeft: depth * 12 }}>
        <div className="flex items-start gap-0.5">
          {children.length > 0 ? (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-label={open ? 'Collapse span' : 'Expand span'}
              aria-expanded={open}
              className="mt-1.5 shrink-0 rounded p-0.5 text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
            >
              {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          ) : (
            <span className="mt-1.5 inline-block h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <button
            type="button"
            onClick={() => onSelect(key)}
            aria-pressed={selected}
            className="min-w-0 flex-1 rounded-lg px-1.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <span className="flex flex-wrap items-center gap-1.5">
              <RunTypeBadge type={span.entity_type} />
              <span className={cn('min-w-0 truncate text-[12.5px] font-medium', failed ? 'text-bad' : 'text-fg')}>
                {span.name || span.entity_type || 'span'}
              </span>
              {failed && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-bad" aria-label="Failed span" />}
              <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-fg-3">{formatMs(duration)}</span>
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-fg-3">
              <span>
                {formatTokens(own.tokens)} tokens
                {rollupDiffers && rollup.tokens !== own.tokens ? ` (${formatTokens(rollup.tokens)} total)` : ''}
              </span>
              {(own.cost > 0 || rollup.cost > 0) && <span>{formatCost(own.cost > 0 ? own.cost : rollup.cost)}</span>}
              <span>+{formatMs(start)}</span>
            </span>
            <span
              className="relative mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-surface-3"
              title={`${formatMs(start)} → ${formatMs(start + duration)}`}
            >
              <span
                className={cn('absolute inset-y-0 rounded-full', spanBarClass(span, failed))}
                style={{ left: `${left}%`, width: `${width}%` }}
              />
            </span>
          </button>
        </div>
      </div>
      {open &&
        children.map((child, index) => (
          <SpanNodeRow
            key={`${spanKey(child)}-${index}`}
            span={child}
            depth={depth + 1}
            total={total}
            filter={filter}
            traceFailed={traceFailed}
            selectedKey={selectedKey}
            onSelect={onSelect}
          />
        ))}
    </div>
  );
}

function SpanDetailPanel({ span, traceFailed, isRoot }: { span: SpanNode; traceFailed: boolean; isRoot: boolean }) {
  const failed = isSpanFailed(span) || (isRoot && traceFailed);
  const own = spanUsage(span);
  const rollup = rollupUsage(span);
  const raw = {
    input: span.input ?? null,
    output: span.output ?? null,
    output_json: span.output_parsed ?? span.output_json ?? null,
  };

  return (
    <Card className="min-w-0 p-3">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <RunTypeBadge type={span.entity_type} />
            <h3 className={cn('min-w-0 break-words text-[13px] font-semibold', failed ? 'text-bad' : 'text-fg')}>
              {span.name || span.entity_type || 'Span'}
            </h3>
            {failed && <AlertTriangle className="h-3.5 w-3.5 text-bad" aria-label="Failed span" />}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-fg-3">
            <span>{formatMs(span.duration_ms)}</span>
            <span>starts at +{formatMs(span.start_offset_ms ?? 0)}</span>
            <span>{formatTokens(own.tokens)} tokens</span>
            {own.cost > 0 && <span>{formatCost(own.cost)}</span>}
          </p>
        </div>
        <CopyButton iconOnly text={() => JSON.stringify(raw, null, 2)} label="Copy span JSON" />
      </div>
      {(rollup.tokens > own.tokens || rollup.cost > own.cost) && (
        <p className="mb-3 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[11px] text-fg-3">
          Includes children: {formatTokens(rollup.tokens)} tokens · {formatCost(rollup.cost)}
        </p>
      )}
      <Tabs defaultValue="pretty">
        <TabsList className="mb-3">
          <TabsTrigger value="pretty">Pretty</TabsTrigger>
          <TabsTrigger value="raw">Raw JSON</TabsTrigger>
          <TabsTrigger value="meta">Metadata</TabsTrigger>
        </TabsList>
        <TabsContent value="pretty" className="space-y-3">
          <div>
            <p className="eyebrow mb-1.5">Input</p>
            <PrettyValue value={span.input} />
          </div>
          <div>
            <p className="eyebrow mb-1.5">Output</p>
            <PrettyValue value={span.output} />
          </div>
          {span.output_parsed || span.output_json ? (
            <div>
              <p className="eyebrow mb-1.5">Parsed output</p>
              <JsonView value={span.output_parsed ?? span.output_json} maxHeight="260px" />
            </div>
          ) : null}
          {span.error && (
            <div className="rounded-lg border border-bad/30 bg-bad-soft p-3 text-xs text-bad">
              <p className="mb-1 font-semibold">Error</p>
              <p className="break-words font-mono text-[11.5px]">{String(span.error)}</p>
            </div>
          )}
        </TabsContent>
        <TabsContent value="raw">
          <JsonView value={raw} maxHeight="440px" />
        </TabsContent>
        <TabsContent value="meta">
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-[150px_minmax(0,1fr)]">
            {[
              ['Span ID', span.span_id ?? '—'],
              ['Parent span ID', span.parent_span_id ?? '—'],
              ['Entity type', span.entity_type ?? 'span'],
              ['Status', span.status ?? (failed ? 'error' : 'completed')],
              ['Start offset', formatMs(span.start_offset_ms ?? 0)],
              ['Duration', formatMs(span.duration_ms)],
              ['Tokens', formatTokens(own.tokens)],
              ['Cost', formatCost(own.cost)],
              ['Model', span.model ?? '—'],
            ].map(([label, value]) => (
              <div key={String(label)} className="contents">
                <dt className="text-fg-3">{label}</dt>
                <dd className={cn('min-w-0 break-words text-fg-2', String(label).includes('ID') && 'font-mono text-[11.5px]')}>
                  {String(value)}
                </dd>
              </div>
            ))}
          </dl>
        </TabsContent>
      </Tabs>
    </Card>
  );
}

/** Two-pane span tree with inline waterfall and details for the selected span. */
export function SpanTimeline({ trace }: { trace: TraceDetail }) {
  const spans = useMemo(() => traceSpansOf(trace), [trace]);
  const total = useMemo(() => totalDurationMs(trace), [trace]);
  const flat = useMemo(() => flattenSpans(spans), [spans]);
  const traceFailed = ['error', 'failed'].includes(String(trace.status ?? '').toLowerCase());
  const [filter, setFilter] = useState<SpanFilter>('all');
  const [selectedKey, setSelectedKey] = useState(() => (spans[0] ? spanKey(spans[0]) : ''));

  const selectedSpan = useMemo(() => findSpan(spans, selectedKey) ?? spans[0], [spans, selectedKey]);

  if (!spans.length) {
    return (
      <EmptyState
        compact
        icon={<AlertTriangle className="h-4 w-4" />}
        title="No spans recorded"
        description="This trace has no span tree or span list from ish-server."
      />
    );
  }

  const errorCount = flat.filter(isSpanFailed).length;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,46%)_minmax(0,54%)]">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Segmented
            ariaLabel="Filter spans"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All spans' },
              { value: 'errors', label: `Errors${errorCount ? ` (${errorCount})` : ''}` },
              { value: 'model', label: 'Model' },
              { value: 'tools', label: 'Tools' },
            ]}
          />
          <span className="text-[11px] text-fg-3">
            {flat.length} span{flat.length === 1 ? '' : 's'} · {formatMs(total)}
          </span>
        </div>
        <div className="rounded-xl border border-line bg-surface-2/40 p-1.5">
          {spans.map((span, index) => (
            <SpanNodeRow
              key={`${spanKey(span)}-${index}`}
              span={span}
              depth={0}
              total={total}
              filter={filter}
              traceFailed={traceFailed}
              selectedKey={selectedSpan ? spanKey(selectedSpan) : ''}
              onSelect={setSelectedKey}
            />
          ))}
          {filter !== 'all' && !spans.some((span) => subtreeMatches(span, filter)) && (
            <p className="px-3 py-6 text-center text-xs text-fg-3">No spans match this filter.</p>
          )}
        </div>
      </div>
      <div className="min-w-0">
        {selectedSpan ? (
          <SpanDetailPanel span={selectedSpan} traceFailed={traceFailed} isRoot={selectedSpan === spans[0]} />
        ) : (
          <EmptyState compact title="Select a span" description="Choose a span in the tree to see its input, output, and metadata." />
        )}
        {trace.checkpoint ? (
          <p className="mt-2 break-all px-1 font-mono text-[10.5px] text-fg-3">
            Checkpoint: {typeof trace.checkpoint === 'string' ? trace.checkpoint : JSON.stringify(trace.checkpoint)}
          </p>
        ) : null}
        <p className="sr-only">Span timeline last updated {formatDateTime(trace.end_time ?? trace.start_time)}</p>
      </div>
    </div>
  );
}
