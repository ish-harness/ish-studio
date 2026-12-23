import { Database, ListChecks, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { addTraceToQueue } from '../../api/studio/queues';
import { useRepoList } from '../../api/studio/hooks';
import { datasetsRepo, examplesRepo, queuesRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { Example } from '../../api/studio/types';
import type { TraceSummary } from '../../api/types';
import { toast } from '../../app/store';
import { Button } from '../../components/ui/Button';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Select } from '../../components/ui/Input';
import { uid } from '../../lib/id';

export interface TraceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  traces: TraceSummary[];
  onDone?: () => void;
}

/** Save one or more traces as dataset examples. */
export function AddTracesToDatasetDialog({ open, onOpenChange, traces, onDone }: TraceDialogProps) {
  const { items: datasets } = useRepoList(datasetsRepo);
  const [datasetId, setDatasetId] = useState('');
  const [split, setSplit] = useState('');
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const dataset = datasets.find((item) => item.id === datasetId);

  useEffect(() => {
    if (!open) return;
    const first = datasets[0];
    setDatasetId((current) => (current && datasets.some((d) => d.id === current) ? current : first?.id ?? ''));
    setSplit((current) => {
      if (first && first.splits.includes(current)) return current;
      return first?.splits[0] ?? 'test';
    });
  }, [open, datasets]);

  useEffect(() => {
    if (dataset && !dataset.splits.includes(split)) setSplit(dataset.splits[0] ?? 'test');
  }, [dataset, split]);

  const save = async () => {
    if (!dataset || !traces.length || busy) return;
    setBusy(true);
    try {
      const now = Date.now();
      const examples: Example[] = traces.map((trace) => ({
        id: uid('ex'),
        datasetId: dataset.id,
        split: split || dataset.splits[0] || 'test',
        inputs: { input: trace.input_prompt ?? '' },
        outputs: { output: trace.final_output ?? trace.output_preview ?? '' },
        metadata: { trace_id: trace.trace_id, agent: trace.agent_name ?? null },
        createdAt: now,
      }));
      await examplesRepo.bulkPut(examples);
      toast(`Added ${examples.length} example${examples.length === 1 ? '' : 's'} to ${dataset.name}`, {
        tone: 'success',
      });
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast('Could not add examples', {
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const loadStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (error) {
      toast('Could not load starter content', {
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setSeeding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add to dataset"
        description={`Save ${traces.length} trace${traces.length === 1 ? '' : 's'} as dataset example${traces.length === 1 ? '' : 's'}.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={!dataset || !traces.length || busy}>
              {busy ? 'Adding…' : `Add ${traces.length} example${traces.length === 1 ? '' : 's'}`}
            </Button>
          </>
        }
      >
        {datasets.length === 0 ? (
          <EmptyState
            compact
            icon={<Database className="h-4 w-4" />}
            title="No datasets yet"
            description="Create a dataset on the Datasets page, or load the starter content to begin."
            action={
              <Button variant="primary" size="sm" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dataset" htmlFor="trace-add-dataset" required>
              <Select
                id="trace-add-dataset"
                value={datasetId}
                onChange={(event) => {
                  const nextId = event.target.value;
                  setDatasetId(nextId);
                  const next = datasets.find((d) => d.id === nextId);
                  setSplit(next?.splits[0] ?? 'test');
                }}
                className="w-full"
              >
                {datasets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Split" htmlFor="trace-add-split" required>
              <Select id="trace-add-split" value={split} onChange={(event) => setSplit(event.target.value)} className="w-full">
                {(dataset?.splits.length ? dataset.splits : ['test']).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-[11.5px] leading-relaxed text-fg-3 sm:col-span-2">
              Each example stores the trace input prompt and final output, with the trace id kept in metadata. You can edit
              examples later on the Datasets page.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Add one or more traces to a single-run or thread annotation queue. */
export function AddTracesToQueueDialog({ open, onOpenChange, traces, onDone }: TraceDialogProps) {
  const { items: queues } = useRepoList(queuesRepo);
  const candidates = useMemo(() => queues.filter((queue) => queue.mode !== 'pairwise'), [queues]);
  const [queueId, setQueueId] = useState('');
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQueueId((current) =>
      current && candidates.some((queue) => queue.id === current) ? current : candidates[0]?.id ?? '',
    );
  }, [open, candidates]);

  const queue = candidates.find((item) => item.id === queueId);

  const save = async () => {
    if (!queue || !traces.length || busy) return;
    setBusy(true);
    try {
      let added = 0;
      for (const trace of traces) {
        const item = await addTraceToQueue(queue.id, trace);
        if (item) added++;
      }
      toast(
        added > 0
          ? `Added ${added} trace${added === 1 ? '' : 's'} to ${queue.name}`
          : 'These traces are already in the queue',
        { tone: added > 0 ? 'success' : 'info' },
      );
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast('Could not add traces to the queue', {
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const loadStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (error) {
      toast('Could not load starter content', {
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setSeeding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Add to annotation queue"
        description={`Queue ${traces.length} trace${traces.length === 1 ? '' : 's'} for human review.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={!queue || !traces.length || busy}>
              {busy ? 'Adding…' : `Add ${traces.length} to queue`}
            </Button>
          </>
        }
      >
        {candidates.length === 0 ? (
          <EmptyState
            compact
            icon={<ListChecks className="h-4 w-4" />}
            title="No review queues yet"
            description="Create a single-run or thread queue on the Annotation Queues page, or load the starter content."
            action={
              <Button variant="primary" size="sm" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            <Field label="Queue" htmlFor="trace-add-queue" required>
              <Select id="trace-add-queue" value={queueId} onChange={(event) => setQueueId(event.target.value)} className="w-full">
                {candidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.mode}
                  </option>
                ))}
              </Select>
            </Field>
            {queue && (
              <div className="rounded-lg border border-line bg-surface-2/60 p-3">
                <p className="text-xs text-fg-2">{queue.description || 'No description.'}</p>
                <p className="mt-1.5 text-[11px] text-fg-3">
                  {queue.rubric.length} rubric field{queue.rubric.length === 1 ? '' : 's'}: {queue.rubric.map((field) => field.name).join(', ') || 'none'}
                </p>
              </div>
            )}
            <p className="text-[11.5px] leading-relaxed text-fg-3">
              Traces already waiting in the queue are not duplicated. Reviews are saved as trace scores.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
