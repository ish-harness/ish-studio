import { ListChecks, Pencil, Play, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import { useRepoList } from '../../api/studio/hooks';
import { queueItemsRepo, queuesRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import { QUEUE_MODE_LABELS, queueProgress, sortQueueItems } from '../../api/studio/queues';
import type { AnnotationQueue, QueueItem } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { formatNumber, timeAgo } from '../../lib/format';
import { useQueryState } from '../../lib/useQueryState';
import { QueueFormDialog } from './QueueFormDialog';
import { QueueReviewer } from './QueueReviewer';

function formatScoreValue(value: number | boolean | string): string {
  if (typeof value === 'boolean') return value ? 'Pass' : 'Fail';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(1);
  return String(value);
}

function scoreSummary(queue: AnnotationQueue, item: QueueItem): string {
  const parts: string[] = [];
  if (queue.mode === 'pairwise' && item.winner) {
    parts.push(item.winner === 'tie' ? 'Tie' : `${item.winner.toUpperCase()} preferred`);
  }
  for (const field of queue.rubric) {
    const value = item.scores?.[field.id];
    if (value === undefined || value === null || value === '') continue;
    const text = formatScoreValue(value);
    parts.push(`${field.name}: ${text.length > 28 ? `${text.slice(0, 27)}…` : text}`);
  }
  return parts.join(' · ');
}

export function QueuesPage() {
  const [queueParam, setQueueParam] = useQueryState<string>('queue', '');
  const [itemParam, setItemParam] = useQueryState<string>('item', '');
  const { items: queues, loading } = useRepoList(queuesRepo);
  const { items: allItems } = useRepoList(queueItemsRepo);

  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AnnotationQueue | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnnotationQueue | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const sortedQueues = useMemo(() => [...queues].sort((a, b) => a.createdAt - b.createdAt), [queues]);
  const filteredQueues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sortedQueues;
    return sortedQueues.filter((queue) => `${queue.name} ${queue.description}`.toLowerCase().includes(q));
  }, [sortedQueues, search]);

  const selected = sortedQueues.find((queue) => queue.id === queueParam) ?? sortedQueues[0];

  // Keep the selected queue in the URL once data is available.
  useEffect(() => {
    if (queueParam) return;
    if (selected) setQueueParam(selected.id);
  }, [queueParam, selected, setQueueParam]);

  const selectedItems = useMemo(
    () => sortQueueItems(allItems.filter((item) => item.queueId === selected?.id)),
    [allItems, selected?.id],
  );
  const progress = queueProgress(selectedItems);
  const pendingFirst = useMemo(
    () => selectedItems.filter((item) => item.status === 'pending').sort((a, b) => a.addedAt - b.addedAt),
    [selectedItems],
  );

  const averages = useMemo(() => {
    if (!selected) return [];
    const completed = selectedItems.filter((item) => item.status === 'completed');
    return selected.rubric
      .filter((field) => field.type === 'numeric')
      .map((field) => {
        const values = completed
          .map((item) => item.scores?.[field.id])
          .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
        const avg = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
        return { id: field.id, name: field.name, avg, count: values.length, max: field.max ?? 5 };
      });
  }, [selected, selectedItems]);

  const loadStarter = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      let traceIds: string[] = [];
      try {
        const result = await api.traces.list({ limit: 5, sort: 'start_time' });
        traceIds = result.traces.map((trace) => trace.trace_id);
      } catch {
        // starter content can load without server traces
      }
      await seedStarterData({ traceIds });
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setSeeding(false);
    }
  };

  const openNewQueue = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEditQueue = (queue: AnnotationQueue) => {
    setEditing(queue);
    setFormOpen(true);
  };

  const startReview = () => {
    if (!pendingFirst.length) {
      toast('No pending items in this queue');
      return;
    }
    setItemParam(pendingFirst[0].id);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const ids = allItems.filter((item) => item.queueId === deleteTarget.id).map((item) => item.id);
      if (ids.length) await queueItemsRepo.bulkRemove(ids);
      await queuesRepo.remove(deleteTarget.id);
      if (deleteTarget.id === selected?.id) setQueueParam('');
      if (itemParam) setItemParam('');
      toast('Queue deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast('Could not delete the queue', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Annotation Queues"
        description="Human review with custom rubrics. Single-run and thread queues score runs on ish-server; pairwise queues collect blind A/B votes. Corrections can be saved straight to a dataset."
        actions={
          <>
            {queues.length > 0 && (
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            )}
            <Button variant="primary" onClick={openNewQueue}>
              <Plus className="h-4 w-4" /> New queue
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="py-16 text-center">
          <Spinner label="Loading queues…" />
        </div>
      ) : sortedQueues.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title="No annotation queues yet"
          description="Create a queue with a feedback rubric, then add traces from Traces & Threads or an automation rule. Starter content includes two example queues with items."
          action={
            <>
              <Button variant="primary" onClick={openNewQueue}>
                <Plus className="h-4 w-4" /> New queue
              </Button>
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            </>
          }
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
          {/* Queue list */}
          <Card className="p-3 lg:sticky lg:top-[72px]">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <h2 className="text-[13px] font-semibold text-fg">Queues</h2>
              <span className="text-[11px] text-fg-3">{queues.length}</span>
            </div>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter queues"
                className="pl-8"
                aria-label="Filter queues"
              />
            </div>
            <div className="flex max-h-[62vh] flex-col gap-1.5 overflow-y-auto pr-0.5">
              {filteredQueues.map((queue) => {
                const items = allItems.filter((item) => item.queueId === queue.id);
                const stats = queueProgress(items);
                const active = selected?.id === queue.id;
                return (
                  <button
                    key={queue.id}
                    type="button"
                    onClick={() => {
                      setQueueParam(queue.id);
                      if (itemParam) setItemParam('');
                    }}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      active ? 'border-accent/60 bg-accent-soft/60' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={cn('min-w-0 truncate text-xs font-semibold', active ? 'text-accent' : 'text-fg')}>
                        {queue.name}
                      </span>
                      <span className="shrink-0 text-[10.5px] font-medium text-fg-3">{QUEUE_MODE_LABELS[queue.mode]}</span>
                    </div>
                    {queue.description && (
                      <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-fg-3">{queue.description}</p>
                    )}
                    <div className="mt-2 flex items-center gap-2 text-[11px] text-fg-3">
                      {stats.pending > 0 ? (
                        <Badge tone="warn" dot>
                          {stats.pending} pending
                        </Badge>
                      ) : (
                        <Badge tone="ok" dot>
                          Clear
                        </Badge>
                      )}
                      <span>
                        {stats.completed} / {stats.total} reviewed
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn('h-full rounded-full transition-[width]', stats.pending === 0 && stats.total > 0 ? 'bg-ok' : 'bg-accent')}
                        style={{ width: `${stats.total ? Math.round((stats.completed / stats.total) * 100) : 0}%` }}
                      />
                    </div>
                  </button>
                );
              })}
              {filteredQueues.length === 0 && (
                <p className="px-2 py-4 text-center text-[11.5px] text-fg-3">No queues match “{search}”.</p>
              )}
            </div>
          </Card>

          {/* Queue detail */}
          <div className="min-w-0 space-y-4">
            {!selected ? (
              <EmptyState
                icon={<ListChecks className="h-5 w-5" />}
                title="Select a queue"
                description="Pick a queue on the left to see its items and start reviewing."
              />
            ) : (
              <>
                <Card className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[16px] font-semibold tracking-tight text-fg">{selected.name}</h2>
                        <Badge tone="accent">{QUEUE_MODE_LABELS[selected.mode]}</Badge>
                        {selected.mode === 'pairwise' && selected.blind && <Badge tone="violet">Blind</Badge>}
                      </div>
                      {selected.description && (
                        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-3">{selected.description}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="primary" onClick={startReview} disabled={pendingFirst.length === 0}>
                        <Play className="h-3.5 w-3.5" /> Start review
                      </Button>
                      <Button variant="secondary" onClick={() => openEditQueue(selected)}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        variant="danger-ghost"
                        size="icon"
                        aria-label={`Delete queue ${selected.name}`}
                        title="Delete queue"
                        onClick={() => setDeleteTarget(selected)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      { label: 'Pending', value: progress.pending, tone: progress.pending ? 'text-warn' : 'text-fg' },
                      { label: 'Completed', value: progress.completed, tone: 'text-ok' },
                      { label: 'Skipped', value: progress.skipped, tone: 'text-fg' },
                      { label: 'Total items', value: progress.total, tone: 'text-fg' },
                    ].map((stat) => (
                      <div key={stat.label} className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
                        <p className="text-[11px] font-medium text-fg-3">{stat.label}</p>
                        <p className={cn('mt-0.5 text-lg font-semibold leading-tight', stat.tone)}>{formatNumber(stat.value)}</p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-fg-3">
                      <span>Review progress</span>
                      <span>
                        {progress.completed} of {progress.total} completed
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-3">
                      <div
                        className="h-full rounded-full bg-accent transition-[width]"
                        style={{ width: `${progress.total ? Math.round((progress.completed / progress.total) * 100) : 0}%` }}
                      />
                    </div>
                  </div>

                  {averages.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-3 text-[11.5px] text-fg-3">
                      <span className="font-medium text-fg-2">Rubric averages:</span>
                      {averages.map((entry) => (
                        <span key={entry.id} className="inline-flex items-center gap-1.5">
                          <span>{entry.name}</span>
                          {entry.avg == null ? (
                            <Badge tone="neutral">—</Badge>
                          ) : (
                            <Badge tone="accent">
                              {entry.avg.toFixed(1)} / {entry.max}
                            </Badge>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </Card>

                <Card className="p-4 sm:p-5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-semibold text-fg">Items</h3>
                      <p className="text-[11px] text-fg-3">
                        {selected.mode === 'pairwise'
                          ? 'Blind A/B comparisons waiting for a vote.'
                          : 'Runs added from Traces & Threads, automation rules, or starter content.'}
                      </p>
                    </div>
                    <span className="text-[11px] text-fg-3">{selectedItems.length} items</span>
                  </div>

                  {selectedItems.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<ListChecks className="h-4 w-4" />}
                      title="No items in this queue"
                      description="Open Traces & Threads, select runs, and choose Add to queue. Automation rules can also route matching runs here."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {selectedItems.map((item) => {
                        const summary = scoreSummary(selected, item);
                        const isCompleted = item.status === 'completed';
                        return (
                          <li
                            key={item.id}
                            className={cn(
                              'flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 transition-colors sm:flex-row sm:items-center sm:gap-3',
                              !isCompleted && 'hover:border-line-strong',
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge status={item.status} />
                                {item.traceId ? (
                                  <span className="truncate font-mono text-[11.5px] text-fg-2" title={item.traceId}>
                                    {item.traceId}
                                  </span>
                                ) : (
                                  <span className="text-[12px] font-medium text-fg-2">Pairwise sample</span>
                                )}
                                {item.winner && (
                                  <Badge tone="accent">
                                    {item.winner === 'tie' ? 'Tie' : `${item.winner.toUpperCase()} preferred`}
                                  </Badge>
                                )}
                                {item.savedToDataset && <Badge tone="ok">Saved to dataset</Badge>}
                              </div>
                              <p className="mt-1 text-[11.5px] text-fg-3">
                                Added {timeAgo(item.addedAt / 1000)}
                                {item.completedAt ? ` · reviewed ${timeAgo(item.completedAt / 1000)}` : ''}
                                {summary ? ` · ${summary}` : ''}
                              </p>
                              {item.notes && (
                                <p className="mt-1 line-clamp-2 text-[11.5px] italic text-fg-3">“{item.notes}”</p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Button
                                variant={item.status === 'pending' ? 'primary' : 'secondary'}
                                size="sm"
                                onClick={() => setItemParam(item.id)}
                              >
                                {item.status === 'pending' ? 'Review' : isCompleted ? 'View' : 'Review again'}
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
              </>
            )}
          </div>
        </div>
      )}

      <QueueFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        queue={editing}
        onSaved={(saved) => setQueueParam(saved.id)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete annotation queue"
        description={
          deleteTarget
            ? `Delete “${deleteTarget.name}” and its ${allItems.filter((item) => item.queueId === deleteTarget.id).length} item(s)? Saved trace scores stay on ish-server.`
            : undefined
        }
        confirmLabel="Delete queue"
        tone="danger"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
      />

      {selected && itemParam && (
        <QueueReviewer
          queue={selected}
          itemId={itemParam}
          items={allItems}
          onSelect={(next) => setItemParam(next)}
          onClose={() => setItemParam('')}
        />
      )}
    </div>
  );
}
