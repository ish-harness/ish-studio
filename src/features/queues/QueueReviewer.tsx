import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, RotateCcw, Save, SkipForward, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import { useRepoList } from '../../api/studio/hooks';
import { datasetsRepo, examplesRepo, queueItemsRepo } from '../../api/studio/repos';
import type { AnnotationQueue, Example, QueueItem, RubricField } from '../../api/studio/types';
import type { ChatMessage, TraceDetail } from '../../api/types';
import { toast } from '../../app/store';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { CopyButton } from '../../components/ui/CopyButton';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { Field, Select, Textarea } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { Markdown } from '../../components/ui/Markdown';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { formatCost, formatDateTime, formatMs, formatTokens, prettyJson, timeAgo } from '../../lib/format';
import { uid } from '../../lib/id';
import { traceCostUsd, traceLatencyMs, traceTokens } from '../../lib/queryChips';
import { QUEUE_MODE_LABELS } from '../../api/studio/queues';

type ScoreValue = number | boolean | string;

export interface QueueReviewerProps {
  queue: AnnotationQueue;
  itemId: string;
  items: QueueItem[];
  onSelect: (itemId: string) => void;
  onClose: () => void;
}

function Bubble({ role, children }: { role: string; children: ReactNode }) {
  const isUser = role === 'user';
  return (
    <div
      className={cn(
        'rounded-xl border px-3.5 py-2.5',
        isUser ? 'border-accent/20 bg-accent-soft/70' : 'border-line bg-surface-2',
      )}
    >
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-fg-3">{role}</p>
      {children}
    </div>
  );
}

function messageText(message: ChatMessage): string {
  if (message.content) return String(message.content);
  if (message.tool_calls) {
    try {
      return prettyJson(message.tool_calls);
    } catch {
      return String(message.tool_calls);
    }
  }
  return '';
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const role = String(message.role || 'message').toLowerCase();
  const text = messageText(message);
  if (role === 'assistant') {
    return (
      <Bubble role={message.name ? `${role} · ${message.name}` : role}>
        <Markdown>{text || '—'}</Markdown>
      </Bubble>
    );
  }
  if (role === 'tool') {
    return (
      <Bubble role={message.name ? `tool · ${message.name}` : 'tool'}>
        <pre className="overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface p-2.5 font-mono text-[11.5px] text-fg-2">
          {text || '—'}
        </pre>
      </Bubble>
    );
  }
  return (
    <Bubble role={role}>
      <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-fg-2">{text || '—'}</p>
    </Bubble>
  );
}

function TraceTranscript({ queue, trace }: { queue: AnnotationQueue; trace: TraceDetail }) {
  const messages = trace.session_messages ?? [];
  const userPrompt = trace.input_prompt || messages.find((message) => message.role === 'user')?.content || '';
  const finalOutput = trace.final_output || '';

  if (queue.mode === 'thread') {
    if (messages.length) {
      return (
        <div className="space-y-2.5">
          {messages.map((message, index) => (
            <MessageBubble key={index} message={message} />
          ))}
        </div>
      );
    }
    return (
      <div className="space-y-2.5">
        <Bubble role="user">
          <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-fg-2">{String(userPrompt || '—')}</p>
        </Bubble>
        <Bubble role="assistant">
          <Markdown>{String(finalOutput || '—')}</Markdown>
        </Bubble>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <Bubble role="user">
        <p className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-fg-2">{String(userPrompt || '—')}</p>
      </Bubble>
      <Bubble role="assistant">
        <Markdown>{String(finalOutput || '—')}</Markdown>
      </Bubble>
      {messages.length > 2 && (
        <details className="group rounded-xl border border-line bg-surface">
          <summary className="cursor-pointer select-none px-3.5 py-2.5 text-xs font-medium text-fg-2 hover:text-fg">
            Show full transcript ({messages.length} messages)
          </summary>
          <div className="space-y-2.5 border-t border-line p-3">
            {messages.map((message, index) => (
              <MessageBubble key={index} message={message} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

/**
 * Focus-mode reviewer for one annotation queue item. Advances through pending
 * items, submits scores to ish-server, and saves corrections to datasets.
 */
export function QueueReviewer({ queue, itemId, items, onSelect, onClose }: QueueReviewerProps) {
  const open = Boolean(itemId);
  const queueItems = useMemo(() => items.filter((item) => item.queueId === queue.id), [items, queue.id]);
  const item = queueItems.find((entry) => entry.id === itemId);
  const pendingItems = useMemo(
    () => queueItems.filter((entry) => entry.status === 'pending').sort((a, b) => a.addedAt - b.addedAt),
    [queueItems],
  );
  const completedCount = queueItems.filter((entry) => entry.status === 'completed').length;
  const position = pendingItems.findIndex((entry) => entry.id === item?.id) + 1;
  const readOnly = item?.status === 'completed';

  const { items: datasets } = useRepoList(datasetsRepo);
  const traceId = item?.traceId ?? '';
  const traceQuery = useQuery({
    queryKey: ['trace', traceId],
    queryFn: () => api.traces.get(traceId),
    enabled: open && Boolean(traceId),
  });
  const trace = traceQuery.data;

  const [scores, setScores] = useState<Record<string, ScoreValue>>({});
  const [notes, setNotes] = useState('');
  const [correction, setCorrection] = useState('');
  const [winner, setWinner] = useState<'a' | 'b' | 'tie' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saveDatasetId, setSaveDatasetId] = useState('');
  const [saveSplit, setSaveSplit] = useState('');
  const [savedToDataset, setSavedToDataset] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Move focus into the reviewer body so keyboard shortcuts work right away
  // (Radix would otherwise land on the close button inside the header).
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      containerRef.current?.focus({ preventScroll: true });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, itemId]);

  // Reset the form when another item is opened.
  useEffect(() => {
    if (!open) return;
    const next = queueItems.find((entry) => entry.id === itemId);
    setScores((next?.scores ?? {}) as Record<string, ScoreValue>);
    setNotes(next?.notes ?? '');
    setCorrection(next?.correction ?? '');
    setWinner(next?.winner ?? null);
    setSavedToDataset(Boolean(next?.savedToDataset));
    setError('');
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemId]);

  // Prefill the correction editor with the current output once the trace loads.
  useEffect(() => {
    if (!open || !trace) return;
    const original = queueItems.find((entry) => entry.id === itemId)?.correction ?? '';
    if (!original && trace.final_output) {
      setCorrection((current) => (current ? current : String(trace.final_output)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemId, trace?.trace_id]);

  // Default the "save to dataset" target.
  useEffect(() => {
    if (!open || datasets.length === 0) return;
    setSaveDatasetId((current) => {
      if (current && datasets.some((dataset) => dataset.id === current)) return current;
      const first = datasets[0];
      setSaveSplit(first.splits[0] ?? 'train');
      return first.id;
    });
  }, [open, datasets]);

  const selectedDataset = datasets.find((dataset) => dataset.id === saveDatasetId);

  const setScore = (fieldId: string, value: ScoreValue) => {
    setScores((current) => ({ ...current, [fieldId]: value }));
    setError('');
  };

  const validate = useCallback((): string | null => {
    if (!item) return 'This item no longer exists.';
    if (queue.mode === 'pairwise' && !winner) return 'Vote A is better, Tie, or B is better before submitting.';
    for (const field of queue.rubric) {
      if (!field.required) continue;
      const value = scores[field.id];
      if (field.type === 'text') {
        if (typeof value !== 'string' || value.trim() === '') return `Fill in “${field.name}” before submitting.`;
      } else if (value === undefined || value === null || value === '') {
        return `Answer “${field.name}” before submitting.`;
      }
    }
    return null;
  }, [item, queue.mode, queue.rubric, scores, winner]);

  const advance = (currentItemId: string) => {
    const next = pendingItems.find((entry) => entry.id !== currentItemId);
    if (next) onSelect(next.id);
    else {
      onSelect('');
      if (completedCount + 1 >= queueItems.length) toast('All items reviewed', { description: `“${queue.name}” has no pending items left.`, tone: 'success' });
    }
  };

  const submit = useCallback(async () => {
    if (!item || busy || readOnly) return;
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError('');
    try {
      let failed = 0;
      if (item.traceId) {
        const entries = queue.rubric.filter((field) => field.type !== 'text' && scores[field.id] !== undefined && scores[field.id] !== '');
        const jobs: Promise<unknown>[] = entries.map((field) =>
          api.traces.addScore(item.traceId, {
            name: field.name,
            value: scores[field.id],
            comment: notes.trim() || undefined,
          }),
        );
        if (queue.mode === 'pairwise' && winner) {
          jobs.push(
            api.traces.addScore(item.traceId, {
              name: 'pairwise_preference',
              value: winner === 'tie' ? 'Tie' : winner.toUpperCase(),
              comment: notes.trim() || undefined,
            }),
          );
        }
        const settled = await Promise.allSettled(jobs);
        failed = settled.filter((result) => result.status === 'rejected').length;
      }
      const updated: QueueItem = {
        ...item,
        status: 'completed',
        completedAt: Date.now(),
        scores: { ...scores },
        notes: notes.trim() || undefined,
        correction: correction.trim() || undefined,
        winner: queue.mode === 'pairwise' ? winner : item.winner,
        savedToDataset: savedToDataset || item.savedToDataset,
      };
      await queueItemsRepo.put(updated);
      if (failed > 0) {
        toast('Review saved locally', {
          description: `${failed} score${failed === 1 ? '' : 's'} could not be sent to ish-server.`,
          tone: 'info',
        });
      } else {
        toast('Review submitted', { tone: 'success' });
      }
      advance(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the review.');
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, busy, readOnly, validate, scores, notes, correction, winner, queue.mode, queue.rubric, savedToDataset, pendingItems]);

  const skip = useCallback(async () => {
    if (!item || busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      await queueItemsRepo.put({ ...item, status: 'skipped' });
      toast('Item skipped');
      advance(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not skip the item.');
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, busy, readOnly, pendingItems]);

  const reopen = async () => {
    if (!item || busy) return;
    setBusy(true);
    try {
      await queueItemsRepo.put({ ...item, status: 'pending', completedAt: undefined });
      toast('Item reopened for review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reopen the item.');
    } finally {
      setBusy(false);
    }
  };

  const saveCorrection = async () => {
    if (!item || !saveDatasetId) return;
    const text = correction.trim();
    if (!text) {
      setError('Write a corrected output before saving it to a dataset.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const dataset = datasets.find((entry) => entry.id === saveDatasetId);
      const split = saveSplit || dataset?.splits[0] || 'train';
      const example: Example = {
        id: uid('ex'),
        datasetId: saveDatasetId,
        split,
        inputs: { input: trace?.input_prompt ?? '' },
        outputs: { output: text },
        metadata: { trace_id: item.traceId || undefined, queue_item_id: item.id, source: 'annotation_queue' },
        createdAt: Date.now(),
      };
      await examplesRepo.put(example);
      await queueItemsRepo.put({ ...item, correction: text, savedToDataset: true });
      setSavedToDataset(true);
      toast(`Saved to ${dataset?.name ?? 'dataset'}`, { description: `Split: ${split}`, tone: 'success' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the example.');
    } finally {
      setBusy(false);
    }
  };

  // Keyboard shortcuts: 1–5 score the first numeric field, Enter submits, S skips.
  useEffect(() => {
    if (!open || !item || readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (/^[1-5]$/.test(event.key)) {
        const field =
          queue.rubric.find((entry) => entry.type === 'numeric' && entry.required) ??
          queue.rubric.find((entry) => entry.type === 'numeric');
        if (!field) return;
        const value = Number(event.key);
        const min = field.min ?? 1;
        const max = field.max ?? 5;
        if (value >= min && value <= max) {
          event.preventDefault();
          setScore(field.id, value);
        }
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        void skip();
      } else if (event.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        event.preventDefault();
        void submit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.id, readOnly, queue.rubric, skip, submit]);

  const renderRubricField = (field: RubricField) => {
    const value = scores[field.id];
    const label = (
      <div className="mb-1.5">
        <p className="text-xs font-medium text-fg-2">
          {field.name}
          {field.required && <span className="ml-0.5 text-bad">*</span>}
        </p>
        {field.description && <p className="mt-0.5 text-[11px] text-fg-3">{field.description}</p>}
      </div>
    );

    if (field.type === 'numeric') {
      const min = field.min ?? 1;
      const max = field.max ?? 5;
      const options: number[] = [];
      for (let n = min; n <= max && options.length < 11; n++) options.push(n);
      return (
        <div key={field.id}>
          {label}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={field.name}>
            {options.map((n) => (
              <button
                key={n}
                type="button"
                disabled={readOnly}
                aria-pressed={value === n}
                onClick={() => setScore(field.id, n)}
                className={cn(
                  'h-8 min-w-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed',
                  value === n
                    ? 'border-accent bg-accent text-accent-fg shadow-sm'
                    : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:bg-surface-2',
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (field.type === 'categorical') {
      const options = field.options ?? [];
      return (
        <div key={field.id}>
          {label}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={field.name}>
            {options.map((option) => (
              <button
                key={option}
                type="button"
                disabled={readOnly}
                aria-pressed={value === option}
                onClick={() => setScore(field.id, option)}
                className={cn(
                  'inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed',
                  value === option
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:bg-surface-2',
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (field.type === 'boolean') {
      return (
        <div key={field.id}>
          {label}
          <div className="flex gap-2" role="group" aria-label={field.name}>
            <button
              type="button"
              disabled={readOnly}
              aria-pressed={value === true}
              onClick={() => setScore(field.id, true)}
              className={cn(
                'h-8 flex-1 rounded-lg border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed',
                value === true ? 'border-ok bg-ok-soft text-ok' : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:bg-surface-2',
              )}
            >
              Pass
            </button>
            <button
              type="button"
              disabled={readOnly}
              aria-pressed={value === false}
              onClick={() => setScore(field.id, false)}
              className={cn(
                'h-8 flex-1 rounded-lg border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed',
                value === false ? 'border-bad bg-bad-soft text-bad' : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:bg-surface-2',
              )}
            >
              Fail
            </button>
          </div>
        </div>
      );
    }

    return (
      <div key={field.id}>
        {label}
        <Textarea
          rows={2}
          value={typeof value === 'string' ? value : ''}
          readOnly={readOnly}
          onChange={(event) => setScore(field.id, event.target.value)}
          placeholder={`Enter ${field.name.toLowerCase()}`}
          aria-label={field.name}
        />
      </div>
    );
  };

  const pendingCount = queueItems.filter((entry) => entry.status === 'pending').length;
  const outputs = item?.outputs ?? null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        title={`Review item · ${queue.name}`}
        hideHeader
        size="full"
        className="!max-h-[93vh]"
        footer={
          !item ? (
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          ) : readOnly ? (
            <>
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
              <Button variant="primary" onClick={() => void reopen()} disabled={busy}>
                <RotateCcw className="h-3.5 w-3.5" /> Reopen item
              </Button>
            </>
          ) : (
            <>
              <span className="mr-auto hidden text-[11px] text-fg-3 sm:inline">
                Shortcuts: <span className="kbd">1–5</span> score · <span className="kbd">Enter</span> submit ·{' '}
                <span className="kbd">S</span> skip
              </span>
              <Button variant="secondary" onClick={() => void skip()} disabled={busy}>
                <SkipForward className="h-3.5 w-3.5" /> Skip
              </Button>
              <Button variant="primary" onClick={() => void submit()} disabled={busy}>
                <CheckCircle2 className="h-3.5 w-3.5" /> {busy ? 'Saving…' : 'Submit review'}
              </Button>
            </>
          )
        }
      >
        <div ref={containerRef} tabIndex={-1} className="-mx-5 -my-4 flex h-full min-h-0 flex-col outline-none">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-[13.5px] font-semibold text-fg">{queue.name}</p>
                <Badge tone="neutral">{QUEUE_MODE_LABELS[queue.mode]}</Badge>
                {queue.mode === 'pairwise' && queue.blind && <Badge tone="violet">Blind</Badge>}
                {readOnly && <Badge tone="ok">Completed</Badge>}
              </div>
              <p className="mt-0.5 text-[11px] text-fg-3">
                {item
                  ? readOnly
                    ? 'Completed item · read-only review'
                    : `Pending item ${position > 0 ? position : '—'} of ${pendingItems.length}`
                  : 'Item not found'}
                {' · '}
                {completedCount} of {queueItems.length} completed
              </p>
            </div>
            <div className="hidden w-40 sm:block">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${queueItems.length ? Math.round((completedCount / queueItems.length) * 100) : 0}%` }}
                />
              </div>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close reviewer">
              <X className="h-4 w-4" />
            </Button>
          </div>

          {!item ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center">
              <p className="text-sm font-medium text-fg">This item is no longer in the queue.</p>
              <p className="text-xs text-fg-3">Close the reviewer and pick another item.</p>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 gap-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
              {/* Transcript / comparison pane */}
              <div className="min-h-0 overflow-y-auto border-b border-line p-4 sm:p-5 lg:border-b-0 lg:border-r">
                {queue.mode === 'pairwise' ? (
                  <div>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="eyebrow">Compare responses</span>
                      {item.traceId && <span className="font-mono text-[11px] text-fg-3">{item.traceId}</span>}
                      {queue.blind && (
                        <span className="text-[11px] text-fg-3">Blind mode hides where each response came from.</span>
                      )}
                    </div>
                    {outputs ? (
                      <>
                        <div className="grid gap-3 md:grid-cols-2">
                          {(['a', 'b'] as const).map((key) => (
                            <div
                              key={key}
                              className={cn(
                                'rounded-xl border p-3.5 transition-colors',
                                winner === key ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface-2',
                              )}
                            >
                              <div className="mb-2 flex items-center justify-between gap-2">
                                <span className="eyebrow">Response {key.toUpperCase()}</span>
                                {winner === key && (
                                  <Badge tone="accent" dot>
                                    Preferred
                                  </Badge>
                                )}
                              </div>
                              <Markdown>{outputs[key] || '—'}</Markdown>
                            </div>
                          ))}
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Pairwise vote">
                          {(
                            [
                              { key: 'a', label: 'A is better' },
                              { key: 'tie', label: 'Tie' },
                              { key: 'b', label: 'B is better' },
                            ] as const
                          ).map((vote) => (
                            <button
                              key={vote.key}
                              type="button"
                              disabled={readOnly}
                              aria-pressed={winner === vote.key}
                              onClick={() => {
                                setWinner(vote.key);
                                setError('');
                              }}
                              className={cn(
                                'h-10 rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed',
                                winner === vote.key
                                  ? 'border-accent bg-accent text-accent-fg shadow-sm'
                                  : 'border-line bg-surface text-fg-2 hover:border-line-strong hover:bg-surface-2',
                              )}
                            >
                              {vote.label}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="rounded-xl border border-dashed border-line-strong/80 bg-surface-2/40 p-6 text-center text-xs text-fg-3">
                        No candidate outputs are attached to this pairwise item.
                      </div>
                    )}
                  </div>
                ) : !item.traceId ? (
                  <div className="rounded-xl border border-dashed border-line-strong/80 bg-surface-2/40 p-6 text-center text-xs text-fg-3">
                    No trace is linked to this item.
                  </div>
                ) : traceQuery.isLoading ? (
                  <Spinner label="Loading run transcript…" />
                ) : traceQuery.isError ? (
                  <div className="rounded-xl border border-bad/30 bg-bad-soft p-4 text-xs text-bad">
                    Could not load trace {item.traceId}:{' '}
                    {traceQuery.error instanceof Error ? traceQuery.error.message : 'unknown error'}
                    <div className="mt-2">
                      <Button size="xs" variant="secondary" onClick={() => void traceQuery.refetch()}>
                        Retry
                      </Button>
                    </div>
                  </div>
                ) : trace ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-fg-3">
                      <span className="font-medium text-fg">{trace.agent_name || 'Agent run'}</span>
                      <StatusBadge status={trace.status} />
                      <span>{formatMs(traceLatencyMs(trace))}</span>
                      <span>{formatTokens(traceTokens(trace))} tokens</span>
                      <span>{formatCost(traceCostUsd(trace))}</span>
                      <span title={trace.start_time ? formatDateTime(trace.start_time) : undefined}>{timeAgo(trace.start_time)}</span>
                      <span className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                        {trace.trace_id.slice(0, 12)}…
                        <CopyButton text={trace.trace_id} iconOnly label="Copy trace id" />
                      </span>
                    </div>
                    <TraceTranscript queue={queue} trace={trace} />
                  </div>
                ) : null}

                {/* Correction editor */}
                <div className="mt-5 rounded-xl border border-line bg-surface p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-fg">Correction</p>
                      <p className="text-[11px] text-fg-3">Edit the ideal output, then save it as a dataset example.</p>
                    </div>
                    {savedToDataset && (
                      <Badge tone="ok" dot>
                        Saved to dataset
                      </Badge>
                    )}
                  </div>
                  <Textarea
                    rows={4}
                    value={correction}
                    onChange={(event) => setCorrection(event.target.value)}
                    placeholder="Write the ideal output for this input…"
                    aria-label="Corrected output"
                  />
                  <div className="mt-2.5 flex flex-wrap items-end gap-2">
                    <Field label="Dataset" className="min-w-[150px] flex-1">
                      <Select
                        value={saveDatasetId}
                        onChange={(event) => {
                          const nextId = event.target.value;
                          setSaveDatasetId(nextId);
                          const dataset = datasets.find((entry) => entry.id === nextId);
                          setSaveSplit(dataset?.splits[0] ?? 'train');
                        }}
                        className="w-full"
                        disabled={!datasets.length}
                        aria-label="Target dataset"
                      >
                        {!datasets.length && <option value="">No datasets yet</option>}
                        {datasets.map((dataset) => (
                          <option key={dataset.id} value={dataset.id}>
                            {dataset.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Split" className="w-[120px]">
                      <Select
                        value={saveSplit}
                        onChange={(event) => setSaveSplit(event.target.value)}
                        className="w-full"
                        disabled={!selectedDataset}
                        aria-label="Target split"
                      >
                        {(selectedDataset?.splits ?? ['train']).map((split) => (
                          <option key={split} value={split}>
                            {split}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Button
                      variant="secondary"
                      onClick={() => void saveCorrection()}
                      disabled={busy || !saveDatasetId || !correction.trim()}
                    >
                      <Save className="h-3.5 w-3.5" /> Save to dataset
                    </Button>
                  </div>
                </div>
              </div>

              {/* Rubric pane */}
              <div className="min-h-0 overflow-y-auto bg-surface-2/40 p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="eyebrow">Feedback rubric</span>
                  {pendingCount > 0 && <Badge tone="warn">{pendingCount} pending</Badge>}
                </div>
                <div className="space-y-4">
                  {queue.rubric.map(renderRubricField)}
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-fg-2">Score comment</p>
                    <Textarea
                      rows={3}
                      value={notes}
                      readOnly={readOnly}
                      onChange={(event) => setNotes(event.target.value)}
                      placeholder="Optional context for other reviewers (attached as the score comment)."
                      aria-label="Score comment"
                    />
                  </div>
                </div>

                {item.status === 'skipped' && (
                  <p className="mt-4 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[11.5px] text-warn">
                    This item was skipped earlier. It becomes available again when you open it and complete the review.
                  </p>
                )}
                {error && (
                  <p className="mt-4 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
                    {error}
                  </p>
                )}
                {item.traceId && (
                  <details className="mt-4 rounded-lg border border-line bg-surface">
                    <summary className="cursor-pointer select-none px-3 py-2 text-[11.5px] font-medium text-fg-2 hover:text-fg">
                      Run metadata
                    </summary>
                    <div className="border-t border-line p-3">
                      <JsonView
                        value={{
                          trace_id: item.traceId,
                          agent: trace?.agent_name,
                          status: trace?.status,
                          model: trace?.model,
                          tags: trace?.tags,
                          latency_ms: trace ? traceLatencyMs(trace) : undefined,
                          tokens: trace ? traceTokens(trace) : undefined,
                          cost_usd: trace ? traceCostUsd(trace) : undefined,
                        }}
                        maxHeight="220px"
                      />
                    </div>
                  </details>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
