import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight, Database, MessageSquare, MoreHorizontal, RefreshCw } from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../api/client';
import type { ChatMessage, Score, TraceDetail } from '../../api/types';
import { toast } from '../../app/store';
import { Badge, RunTypeBadge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { CopyButton } from '../../components/ui/CopyButton';
import { Drawer } from '../../components/ui/Drawer';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '../../components/ui/Dropdown';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { Markdown } from '../../components/ui/Markdown';
import { Spinner } from '../../components/ui/Spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import { cn } from '../../lib/cn';
import {
  formatCost,
  formatDateTime,
  formatMs,
  formatNumber,
  formatTokens,
  truncate,
  timeAgo,
} from '../../lib/format';
import { traceCostUsd, traceFeedbackScore, traceLatencyMs, traceModel, traceTokens } from '../../lib/queryChips';
import { SpanTimeline } from './SpanTimeline';
import { AddTracesToDatasetDialog } from './TracesDialogs';
import { EMPTY_USAGE, addUsage, flattenSpans, spanKey, spanUsage, traceSpansOf } from './spanUtils';

export function scoreTone(value: unknown): 'ok' | 'bad' | 'neutral' {
  if (typeof value === 'boolean') return value ? 'ok' : 'bad';
  if (typeof value === 'number') return value < 0.5 ? 'bad' : 'ok';
  const text = String(value ?? '').toLowerCase();
  if (['false', 'fail', 'failed', 'no'].includes(text)) return 'bad';
  if (['true', 'pass', 'passed', 'yes'].includes(text)) return 'ok';
  return 'neutral';
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-fg-3">{label}</p>
      <p className="mt-0.5 text-[13px] font-semibold tabular-nums text-fg">{value}</p>
    </div>
  );
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const role = String(message.role || 'assistant').toLowerCase();
  const content = message.content ?? '';
  const isUser = role === 'user';
  const isAssistant = role === 'assistant';
  const isTool = role === 'tool';
  const isSystem = role === 'system';
  return (
    <div
      className={cn(
        'rounded-xl border p-3',
        isUser ? 'border-accent/20 bg-accent-soft/50' : isAssistant ? 'border-line bg-surface-2' : 'border-line bg-surface',
      )}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-fg-3">
          {message.name ? `${role} · ${message.name}` : role}
        </span>
        {message.created_at ? <span className="text-[10.5px] text-fg-3">{formatDateTime(message.created_at)}</span> : null}
        {message.trace_id ? <span className="font-mono text-[10px] text-fg-3">{message.trace_id}</span> : null}
      </div>
      {content &&
        (isTool || isSystem ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-fg-2">{content}</pre>
        ) : (
          <Markdown>{content}</Markdown>
        ))}
      {message.tool_calls != null && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] font-medium text-fg-3 hover:text-fg">Tool calls</summary>
          <JsonView className="mt-1.5" value={message.tool_calls} maxHeight="240px" />
        </details>
      )}
      {!content && message.tool_calls == null && <p className="text-xs text-fg-3">No content</p>}
    </div>
  );
}

export function MessagesTab({ trace }: { trace: TraceDetail }) {
  const messages: ChatMessage[] = trace.session_messages?.length
    ? trace.session_messages
    : [
        { role: 'user', content: trace.input_prompt ?? '', created_at: trace.start_time },
        { role: 'assistant', content: trace.final_output ?? trace.output_preview ?? '', created_at: trace.end_time ?? undefined },
      ];
  const visible = messages.filter((message) => (message.content ?? '') !== '' || message.tool_calls != null);
  if (!visible.length) {
    return (
      <EmptyState
        compact
        icon={<MessageSquare className="h-4 w-4" />}
        title="No messages recorded"
        description="This trace has no session messages, input prompt, or final output."
      />
    );
  }
  return (
    <div className="space-y-3">
      {visible.map((message, index) => (
        <MessageBubble key={index} message={message} />
      ))}
    </div>
  );
}

function JsonTab({ trace }: { trace: TraceDetail }) {
  const spans = trace.span_tree ?? trace.spans ?? [];
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="eyebrow">Input</p>
          <CopyButton iconOnly text={trace.input_prompt ?? ''} label="Copy input" />
        </div>
        <JsonView value={trace.input_prompt ?? ''} maxHeight="220px" emptyLabel="No input prompt" />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="eyebrow">Output</p>
          <CopyButton iconOnly text={trace.final_output ?? trace.output_preview ?? ''} label="Copy output" />
        </div>
        <JsonView value={trace.final_output ?? trace.output_preview ?? ''} maxHeight="220px" emptyLabel="No output" />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="eyebrow">Spans</p>
          <CopyButton iconOnly text={() => JSON.stringify(spans, null, 2)} label="Copy spans JSON" />
        </div>
        <JsonView value={spans} maxHeight="300px" emptyLabel="No spans" />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="eyebrow">Full trace JSON</p>
          <CopyButton iconOnly text={() => JSON.stringify(trace, null, 2)} label="Copy full trace JSON" />
        </div>
        <details>
          <summary className="cursor-pointer text-[11.5px] font-medium text-accent hover:underline">Show full trace object</summary>
          <JsonView className="mt-1.5" value={trace} maxHeight="360px" />
        </details>
      </div>
    </div>
  );
}

function TokensCostTab({ trace }: { trace: TraceDetail }) {
  const spans = flattenSpans(traceSpansOf(trace));
  const modelSpans = spans.filter((span) =>
    ['model', 'llm', 'generation'].includes(String(span.entity_type ?? '').toLowerCase()),
  );
  const considered = modelSpans.length ? modelSpans : spans;
  const usage = considered.reduce((acc, span) => addUsage(acc, spanUsage(span)), EMPTY_USAGE);
  const rows = spans.filter((span) => {
    const u = spanUsage(span);
    return u.tokens > 0 || u.cost > 0 || ['model', 'llm', 'generation'].includes(String(span.entity_type ?? '').toLowerCase());
  });
  const cards: [string, string][] = [
    ['Prompt tokens', formatNumber(usage.prompt)],
    ['Completion tokens', formatNumber(usage.completion)],
    ['Cached tokens', formatNumber(usage.cached)],
    ['Reasoning tokens', formatNumber(usage.reasoning)],
    ['Total tokens', formatNumber(usage.tokens || traceTokens(trace))],
    ['Estimated cost', formatCost(usage.cost || traceCostUsd(trace))],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-surface-2/60 p-3">
            <p className="text-[10.5px] font-medium uppercase tracking-wide text-fg-3">{label}</p>
            <p className="mt-1 text-[17px] font-semibold tabular-nums text-fg">{value}</p>
          </div>
        ))}
      </div>
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="table-base">
            <thead>
              <tr>
                <th>Span</th>
                <th>Type</th>
                <th>Prompt</th>
                <th>Completion</th>
                <th>Tokens</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((span, index) => {
                const u = spanUsage(span);
                return (
                  <tr key={`${spanKey(span)}-${index}`}>
                    <td className="font-medium text-fg">{span.name || span.entity_type || 'span'}</td>
                    <td>
                      <RunTypeBadge type={span.entity_type} />
                    </td>
                    <td>{formatNumber(u.prompt)}</td>
                    <td>{formatNumber(u.completion)}</td>
                    <td>{formatNumber(u.tokens)}</td>
                    <td>{formatCost(u.cost)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-fg-3">No per-span usage metadata was recorded for this trace.</p>
      )}
    </div>
  );
}

function MetadataTab({ trace }: { trace: TraceDetail }) {
  const spans = flattenSpans(traceSpansOf(trace));
  const rows: [string, ReactNode][] = [
    ['Agent', trace.agent_name || '—'],
    ['Status', trace.status || '—'],
    ['Model', traceModel(trace) || '—'],
    ['Session', trace.session_id || '—'],
    ['Trace ID', <span className="break-all font-mono text-[11.5px]">{trace.trace_id}</span>],
    ['Start time', trace.start_time ? `${formatDateTime(trace.start_time)} (${timeAgo(trace.start_time)})` : '—'],
    ['End time', trace.end_time ? formatDateTime(trace.end_time) : '—'],
    ['Duration', formatMs(traceLatencyMs(trace))],
    ['TTFT', trace.ttft_ms != null ? formatMs(trace.ttft_ms) : '—'],
    ['Spans', String(trace.span_count ?? spans.length)],
    [
      'Tags',
      trace.tags?.length ? (
        <span className="flex flex-wrap gap-1">
          {trace.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </span>
      ) : (
        '—'
      ),
    ],
    [
      'Checkpoint',
      trace.checkpoint ? (
        <code className="break-all font-mono text-[11px]">
          {typeof trace.checkpoint === 'string' ? trace.checkpoint : JSON.stringify(trace.checkpoint)}
        </code>
      ) : (
        '—'
      ),
    ],
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-[130px_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-fg-3">{label}</dt>
            <dd className="min-w-0 break-words text-fg-2">{value}</dd>
          </div>
        ))}
      </dl>
      {trace.metadata && Object.keys(trace.metadata).length > 0 && (
        <div>
          <p className="eyebrow mb-1.5">Metadata</p>
          <JsonView value={trace.metadata} maxHeight="240px" />
        </div>
      )}
      {trace.extra && Object.keys(trace.extra).length > 0 && (
        <div>
          <p className="eyebrow mb-1.5">Extra</p>
          <JsonView value={trace.extra} maxHeight="240px" />
        </div>
      )}
    </div>
  );
}

function ScoreRow({ score }: { score: Score }) {
  return (
    <div className="flex flex-wrap items-start gap-2 rounded-lg border border-line bg-surface-2/60 p-2.5">
      <Badge tone={scoreTone(score.value)}>
        {score.name}: {String(score.value)}
      </Badge>
      {score.comment && <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-2">{score.comment}</p>}
      <span className="ml-auto shrink-0 text-[10.5px] text-fg-3">
        {score.source ?? 'feedback'}
        {score.created_at ? ` · ${timeAgo(score.created_at)}` : ''}
      </span>
    </div>
  );
}

function ScoreForm({ traceId, onSaved }: { traceId: string; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'number' | 'boolean'>('number');
  const [value, setValue] = useState('');
  const [boolValue, setBoolValue] = useState('true');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Score name is required.');
      return;
    }
    const numericValue = Number(value);
    if (kind === 'number' && (value.trim() === '' || Number.isNaN(numericValue))) {
      setError('Enter a numeric score value.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.traces.addScore(traceId, {
        name: name.trim(),
        value: kind === 'boolean' ? boolValue === 'true' : numericValue,
        comment: comment.trim() || undefined,
      });
      setName('');
      setValue('');
      setComment('');
      toast('Score saved', { tone: 'success' });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save score.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-xl border border-line bg-surface-2/50 p-3">
      <p className="mb-2.5 text-xs font-semibold text-fg">Add a score</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Field label="Score name" htmlFor="score-name" required>
          <Input
            id="score-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. correctness"
          />
        </Field>
        <Field label="Type" htmlFor="score-kind">
          <Select
            id="score-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as 'number' | 'boolean')}
            className="w-full"
          >
            <option value="number">Numeric</option>
            <option value="boolean">Boolean</option>
          </Select>
        </Field>
        <Field label={kind === 'boolean' ? 'Value' : 'Numeric value'} htmlFor="score-value" required>
          {kind === 'boolean' ? (
            <Select id="score-value" value={boolValue} onChange={(event) => setBoolValue(event.target.value)} className="w-full">
              <option value="true">Pass / true</option>
              <option value="false">Fail / false</option>
            </Select>
          ) : (
            <Input
              id="score-value"
              type="number"
              step="any"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="0 – 1 or 1 – 5"
            />
          )}
        </Field>
        <Field label="Comment" htmlFor="score-comment">
          <Input
            id="score-comment"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Optional note"
          />
        </Field>
      </div>
      {error && (
        <p className="mt-2 rounded-lg border border-bad/30 bg-bad-soft px-2.5 py-1.5 text-xs text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex justify-end">
        <Button type="submit" variant="primary" size="sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save score'}
        </Button>
      </div>
    </form>
  );
}

function FeedbackTab({ trace, onChanged }: { trace: TraceDetail; onChanged: () => void }) {
  const scores = trace.scores ?? [];
  return (
    <div className="space-y-4">
      {scores.length > 0 ? (
        <div className="space-y-2">
          {scores.map((score, index) => (
            <ScoreRow key={score.score_id ?? index} score={score} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line-strong/70 bg-surface-2/40 p-4 text-xs leading-relaxed text-fg-3">
          No feedback yet. Scores submitted here are saved on the trace through the trace scores API and appear in
          feedback filters.
        </div>
      )}
      <ScoreForm traceId={trace.trace_id} onSaved={onChanged} />
    </div>
  );
}

function TraceContent({
  trace,
  onOpenPlayground,
  onAddToDataset,
  onChanged,
}: {
  trace: TraceDetail;
  onOpenPlayground: () => void;
  onAddToDataset: () => void;
  onChanged: () => void;
}) {
  const spans = useMemo(() => flattenSpans(traceSpansOf(trace)), [trace]);
  const modelSpans = spans.filter((span) =>
    ['model', 'llm', 'generation'].includes(String(span.entity_type ?? '').toLowerCase()),
  );
  const considered = modelSpans.length ? modelSpans : spans;
  const usage = considered.reduce((acc, span) => addUsage(acc, spanUsage(span)), EMPTY_USAGE);
  const feedback = traceFeedbackScore(trace);
  const latency = traceLatencyMs(trace);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-3 sm:px-5">
        <StatusBadge status={trace.status} />
        <Badge tone="outline">{trace.agent_name || 'agent'}</Badge>
        {traceModel(trace) && <Badge tone="info">{traceModel(trace)}</Badge>}
        {trace.session_id && <Badge tone="violet">session {trace.session_id.slice(0, 12)}</Badge>}
        {(trace.tags ?? []).map((tag) => (
          <Badge key={tag} tone="neutral">
            {tag}
          </Badge>
        ))}
        <span className="ml-auto text-[11px] text-fg-3" title={formatDateTime(trace.start_time)}>
          {timeAgo(trace.start_time)}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 px-4 py-3 sm:grid-cols-3 sm:px-5 lg:grid-cols-6">
        <StatTile label="Duration" value={formatMs(latency)} />
        <StatTile label="TTFT" value={trace.ttft_ms != null ? formatMs(trace.ttft_ms) : '—'} />
        <StatTile label="Tokens" value={formatTokens(traceTokens(trace) || usage.tokens)} />
        <StatTile label="Cost" value={formatCost(traceCostUsd(trace) || usage.cost)} />
        <StatTile label="Spans" value={String(spans.length)} />
        <StatTile label="Feedback" value={feedback != null ? feedback.toFixed(2) : '—'} />
      </div>

      <div className="px-4 pb-2 sm:px-5">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={onOpenPlayground}>
            <ArrowUpRight className="h-3.5 w-3.5" /> Open in Playground
          </Button>
          <Button variant="secondary" size="sm" onClick={onAddToDataset}>
            <Database className="h-3.5 w-3.5" /> Add to dataset
          </Button>
        </div>
      </div>

      <Tabs defaultValue="timeline" key={trace.trace_id} className="px-4 pb-6 sm:px-5">
        <TabsList className="mb-3">
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="messages">Messages</TabsTrigger>
          <TabsTrigger value="json">JSON</TabsTrigger>
          <TabsTrigger value="tokens">Tokens &amp; Cost</TabsTrigger>
          <TabsTrigger value="metadata">Metadata</TabsTrigger>
          <TabsTrigger value="scores">Feedback &amp; Scores</TabsTrigger>
        </TabsList>
        <TabsContent value="timeline">
          <SpanTimeline trace={trace} />
        </TabsContent>
        <TabsContent value="messages">
          <MessagesTab trace={trace} />
        </TabsContent>
        <TabsContent value="json">
          <JsonTab trace={trace} />
        </TabsContent>
        <TabsContent value="tokens">
          <TokensCostTab trace={trace} />
        </TabsContent>
        <TabsContent value="metadata">
          <MetadataTab trace={trace} />
        </TabsContent>
        <TabsContent value="scores">
          <FeedbackTab trace={trace} onChanged={onChanged} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export interface TraceInspectorProps {
  traceId: string | null;
  onOpenChange: (open: boolean) => void;
}

/** Slide-over inspector for one trace: span tree, messages, usage, and scores. */
export function TraceInspector({ traceId, onOpenChange }: TraceInspectorProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [datasetOpen, setDatasetOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['trace', traceId],
    queryFn: () => api.traces.get(traceId as string),
    enabled: Boolean(traceId),
    staleTime: 5000,
  });
  const trace = detailQuery.data;

  const openInPlayground = () => {
    if (!trace) return;
    onOpenChange(false);
    navigate({ to: '/playground', search: { trace: trace.trace_id } } as never);
  };

  const title = trace ? (
    <span className="block truncate">{truncate(trace.input_prompt || trace.agent_name || trace.trace_id, 64)}</span>
  ) : (
    'Trace inspector'
  );
  const description = trace ? (
    <span className="font-mono">{trace.trace_id}</span>
  ) : (
    'Inspect spans, messages, usage, and feedback'
  );

  const headerExtra = trace ? (
    <>
      <StatusBadge status={trace.status} />
      <CopyButton iconOnly text={trace.trace_id} label="Copy trace ID" />
      <DropdownMenu>
        <DropdownTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Trace actions">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownTrigger>
        <DropdownContent align="end">
          <DropdownItem onSelect={openInPlayground}>
            <ArrowUpRight className="h-3.5 w-3.5" /> Open in Playground
          </DropdownItem>
          <DropdownItem onSelect={() => setDatasetOpen(true)}>
            <Database className="h-3.5 w-3.5" /> Add to dataset
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>
    </>
  ) : undefined;

  return (
    <Drawer
      open={Boolean(traceId)}
      onOpenChange={(open) => {
        if (!open) onOpenChange(false);
      }}
      title={title}
      description={description}
      headerExtra={headerExtra}
      defaultWidth={880}
    >
      {detailQuery.isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner label="Loading trace…" />
        </div>
      ) : detailQuery.isError ? (
        <div className="p-5 sm:p-6">
          <EmptyState
            icon={<RefreshCw className="h-4 w-4" />}
            title="Could not load trace"
            description={detailQuery.error instanceof Error ? detailQuery.error.message : 'The server did not return this trace.'}
            action={
              <Button variant="secondary" size="sm" onClick={() => void detailQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </div>
      ) : trace ? (
        <>
          <TraceContent
            trace={trace}
            onOpenPlayground={openInPlayground}
            onAddToDataset={() => setDatasetOpen(true)}
            onChanged={() => {
              void queryClient.invalidateQueries({ queryKey: ['trace', trace.trace_id] });
              void queryClient.invalidateQueries({ queryKey: ['traces'] });
            }}
          />
          <AddTracesToDatasetDialog open={datasetOpen} onOpenChange={setDatasetOpen} traces={[trace]} />
        </>
      ) : traceId ? (
        <div className="p-6">
          <EmptyState compact title="Trace not found" description="This trace id was not found on the server." />
        </div>
      ) : null}
    </Drawer>
  );
}
