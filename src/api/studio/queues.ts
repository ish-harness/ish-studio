import { uid } from '../../lib/id';
import type { TraceDetail, TraceSummary } from '../types';
import { queueItemsRepo, queuesRepo } from './repos';
import type { AnnotationQueue, QueueItem } from './types';

/**
 * Add a trace to an annotation queue. Pending duplicates for the same queue and
 * trace are reused. Returns null when the queue does not exist.
 */
export async function addTraceToQueue(
  queueId: string,
  trace: TraceSummary | TraceDetail,
  options?: { outputs?: { a: string; b: string } },
): Promise<QueueItem | null> {
  const queue = await queuesRepo.get(queueId);
  if (!queue) return null;
  const traceId = trace.trace_id;
  const existing = (await queueItemsRepo.list()).find(
    (item) => item.queueId === queueId && item.traceId === traceId && item.status === 'pending',
  );
  if (existing) return existing;
  const item: QueueItem = {
    id: uid('qi'),
    queueId,
    traceId,
    status: 'pending',
    addedAt: Date.now(),
    scores: {},
    outputs: options?.outputs ?? null,
  };
  await queueItemsRepo.put(item);
  return item;
}

export interface QueueProgress {
  total: number;
  pending: number;
  completed: number;
  skipped: number;
}

export function queueProgress(items: QueueItem[]): QueueProgress {
  const progress: QueueProgress = { total: items.length, pending: 0, completed: 0, skipped: 0 };
  for (const item of items) {
    if (item.status === 'pending') progress.pending++;
    else if (item.status === 'completed') progress.completed++;
    else progress.skipped++;
  }
  return progress;
}

export const QUEUE_MODE_LABELS: Record<AnnotationQueue['mode'], string> = {
  single: 'Single run',
  thread: 'Thread',
  pairwise: 'Pairwise',
};

/** Sort pending items first, then newest first. */
export function sortQueueItems(items: QueueItem[]): QueueItem[] {
  const rank: Record<QueueItem['status'], number> = { pending: 0, skipped: 1, completed: 2 };
  return [...items].sort((a, b) => rank[a.status] - rank[b.status] || b.addedAt - a.addedAt);
}
