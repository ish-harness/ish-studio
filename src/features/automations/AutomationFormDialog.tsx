import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { automationsRepo } from '../../api/studio/repos';
import type {
  AnnotationQueue,
  AutomationAction,
  AutomationRule,
  Dataset,
  Evaluator,
  FilterChip,
} from '../../api/studio/types';
import { toast } from '../../app/store';
import { Button } from '../../components/ui/Button';
import { Switch } from '../../components/ui/Checkbox';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { uid } from '../../lib/id';
import { chipToString } from '../../lib/queryChips';

interface EditableFilter {
  id: string;
  key: string;
  op: FilterChip['op'];
  value: string;
}

const FILTER_KEYS: { value: string; label: string; placeholder: string }[] = [
  { value: 'status', label: 'Status', placeholder: 'error' },
  { value: 'latency', label: 'Latency', placeholder: '5000ms or 5s' },
  { value: 'tokens', label: 'Tokens', placeholder: '5000' },
  { value: 'cost', label: 'Cost (USD)', placeholder: '0.05' },
  { value: 'model', label: 'Model', placeholder: 'gpt-4o' },
  { value: 'agent', label: 'Agent', placeholder: 'support-agent' },
  { value: 'tag', label: 'Tag', placeholder: 'production' },
  { value: 'feedback', label: 'Feedback score', placeholder: '0.5' },
  { value: 'error', label: 'Has error', placeholder: 'true' },
  { value: 'name', label: 'Run name', placeholder: 'support-reply' },
];

const FILTER_OPS: FilterChip['op'][] = ['=', '>', '<', '>=', '<='];

const TARGETS: { value: AutomationRule['target']; label: string }[] = [
  { value: 'traces', label: 'Traces' },
  { value: 'runs', label: 'Runs' },
  { value: 'threads', label: 'Threads' },
];

const ACTION_TYPES: { value: AutomationAction['type']; label: string }[] = [
  { value: 'add_to_queue', label: 'Add to annotation queue' },
  { value: 'add_to_dataset', label: 'Add to dataset' },
  { value: 'run_evaluator', label: 'Run evaluator' },
  { value: 'webhook', label: 'Trigger webhook' },
];

function blankFilter(key = 'status'): EditableFilter {
  return { id: uid('flt'), key, op: '=', value: '' };
}

export interface AutomationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule?: AutomationRule | null;
  queues: AnnotationQueue[];
  datasets: Dataset[];
  evaluators: Evaluator[];
}

export function AutomationFormDialog({ open, onOpenChange, rule, queues, datasets, evaluators }: AutomationFormDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [target, setTarget] = useState<AutomationRule['target']>('traces');
  const [samplingPercent, setSamplingPercent] = useState('100');
  const [filters, setFilters] = useState<EditableFilter[]>([blankFilter()]);
  const [actionType, setActionType] = useState<AutomationAction['type']>('add_to_queue');
  const [queueId, setQueueId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [evaluatorId, setEvaluatorId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(rule?.name ?? '');
    setDescription(rule?.description ?? '');
    setTarget(rule?.target ?? 'traces');
    setSamplingPercent(rule ? String(Math.round((rule.samplingRate ?? 1) * 100)) : '100');
    setFilters(rule?.filters?.length ? rule.filters.map((filter) => ({ id: uid('flt'), key: filter.key, op: filter.op, value: filter.value })) : [blankFilter()]);
    setActionType(rule?.action?.type ?? 'add_to_queue');
    setQueueId(rule?.action?.queueId ?? queues[0]?.id ?? '');
    setDatasetId(rule?.action?.datasetId ?? datasets[0]?.id ?? '');
    setEvaluatorId(rule?.action?.evaluatorId ?? evaluators[0]?.id ?? '');
    setWebhookUrl(rule?.action?.webhookUrl ?? '');
    setEnabled(rule?.enabled ?? true);
    setError('');
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rule]);

  const updateFilter = (id: string, patch: Partial<EditableFilter>) => {
    setFilters((current) => current.map((filter) => (filter.id === id ? { ...filter, ...patch } : filter)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the rule a name.');
      return;
    }
    const percent = Number(samplingPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setError('Sampling rate must be between 0 and 100.');
      return;
    }
    const chips: FilterChip[] = filters
      .filter((filter) => filter.value.trim() !== '')
      .map((filter) => ({ key: filter.key, op: filter.op, value: filter.value.trim() }));

    const action: AutomationAction = { type: actionType };
    if (actionType === 'add_to_queue') {
      if (!queueId) {
        setError('Choose an annotation queue for this action.');
        return;
      }
      action.queueId = queueId;
    } else if (actionType === 'add_to_dataset') {
      if (!datasetId) {
        setError('Choose a dataset for this action.');
        return;
      }
      action.datasetId = datasetId;
    } else if (actionType === 'run_evaluator') {
      if (!evaluatorId) {
        setError('Choose an evaluator for this action.');
        return;
      }
      action.evaluatorId = evaluatorId;
    } else if (actionType === 'webhook') {
      if (!webhookUrl.trim()) {
        setError('Enter a webhook URL for this action.');
        return;
      }
      action.webhookUrl = webhookUrl.trim();
    }

    setBusy(true);
    setError('');
    try {
      const saved: AutomationRule = {
        id: rule?.id ?? uid('aut'),
        name: trimmed,
        description: description.trim() || undefined,
        target,
        filters: chips,
        samplingRate: Math.min(1, Math.max(0, percent / 100)),
        action,
        enabled,
        createdAt: rule?.createdAt ?? Date.now(),
        executions: rule?.executions ?? [],
      };
      await automationsRepo.put(saved);
      toast(rule ? 'Automation rule updated' : 'Automation rule created', { tone: 'success' });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the rule.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={rule ? 'Edit automation rule' : 'New automation rule'}
        description="Match recent traces with filter chips, then sample and act on them. Studio runs rules in the browser."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="automation-form" disabled={busy}>
              {busy ? 'Saving…' : rule ? 'Save rule' : 'Create rule'}
            </Button>
          </>
        }
      >
        <form id="automation-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
            <Field label="Name" required>
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Route errors to triage queue" autoFocus />
            </Field>
            <Field label="Target">
              <Select value={target} onChange={(event) => setTarget(event.target.value as AutomationRule['target'])} className="w-full">
                {TARGETS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Description">
            <Textarea rows={2} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Why does this rule exist?" />
          </Field>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-fg">Filters</p>
                <p className="text-[11px] text-fg-3">Same query chips as Traces &amp; Threads. Remove every row to match all traces.</p>
              </div>
              <Button variant="secondary" size="xs" onClick={() => setFilters((current) => [...current, blankFilter()])}>
                <Plus className="h-3.5 w-3.5" /> Add filter
              </Button>
            </div>
            <div className="space-y-2">
              {filters.map((filter) => {
                const meta = FILTER_KEYS.find((entry) => entry.value === filter.key);
                return (
                  <div key={filter.id} className="grid items-center gap-2 sm:grid-cols-[150px_82px_minmax(0,1fr)_auto]">
                    <Select
                      value={filter.key}
                      onChange={(event) => updateFilter(filter.id, { key: event.target.value })}
                      className="w-full"
                      aria-label="Filter field"
                    >
                      {FILTER_KEYS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={filter.op}
                      onChange={(event) => updateFilter(filter.id, { op: event.target.value as FilterChip['op'] })}
                      className="w-full"
                      aria-label="Filter operator"
                    >
                      {FILTER_OPS.map((op) => (
                        <option key={op} value={op}>
                          {op}
                        </option>
                      ))}
                    </Select>
                    <Input
                      value={filter.value}
                      onChange={(event) => updateFilter(filter.id, { value: event.target.value })}
                      placeholder={meta?.placeholder ?? 'Value'}
                      aria-label="Filter value"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setFilters((current) => current.filter((entry) => entry.id !== filter.id))}
                      aria-label="Remove filter"
                      className="text-fg-3 hover:text-bad"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                );
              })}
              {filters.length === 0 && (
                <p className="rounded-lg border border-dashed border-line-strong/80 bg-surface-2/40 px-3 py-2 text-[11.5px] text-fg-3">
                  No filters: this rule matches every trace the runner loads.
                </p>
              )}
            </div>
            {filters.some((filter) => filter.value.trim() !== '') && (
              <p className="mt-2 text-[11px] text-fg-3">
                Match preview:{' '}
                <span className="font-mono text-fg-2">
                  {filters
                    .filter((filter) => filter.value.trim() !== '')
                    .map((filter) => chipToString({ key: filter.key, op: filter.op, value: filter.value.trim() }))
                    .join(' ')}
                </span>
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-[150px_minmax(0,1fr)]">
            <Field label="Sampling rate (%)" hint="0–100. Deterministic per trace id.">
              <Input
                type="number"
                min={0}
                max={100}
                step={1}
                value={samplingPercent}
                onChange={(event) => setSamplingPercent(event.target.value)}
              />
            </Field>
            <Field label="Action">
              <Select value={actionType} onChange={(event) => setActionType(event.target.value as AutomationAction['type'])} className="w-full">
                {ACTION_TYPES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {actionType === 'add_to_queue' && (
            <Field label="Annotation queue" required hint={queues.length ? undefined : 'No queues yet. Create one on the Annotation Queues page.'}>
              <Select value={queueId} onChange={(event) => setQueueId(event.target.value)} className="w-full">
                {!queues.length && <option value="">No queues available</option>}
                {queues.map((queue) => (
                  <option key={queue.id} value={queue.id}>
                    {queue.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {actionType === 'add_to_dataset' && (
            <Field
              label="Dataset"
              required
              hint={datasets.length ? 'Examples are added to the dataset test split, or its first split when there is no test split.' : 'No datasets yet. Create one on the Datasets page.'}
            >
              <Select value={datasetId} onChange={(event) => setDatasetId(event.target.value)} className="w-full">
                {!datasets.length && <option value="">No datasets available</option>}
                {datasets.map((dataset) => (
                  <option key={dataset.id} value={dataset.id}>
                    {dataset.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {actionType === 'run_evaluator' && (
            <Field
              label="Evaluator"
              required
              hint={evaluators.length ? 'The evaluator runs on the trace input/output and posts a score to ish-server.' : 'No evaluators yet. Create one on the Evaluators page.'}
            >
              <Select value={evaluatorId} onChange={(event) => setEvaluatorId(event.target.value)} className="w-full">
                {!evaluators.length && <option value="">No evaluators available</option>}
                {evaluators.map((evaluator) => (
                  <option key={evaluator.id} value={evaluator.id}>
                    {evaluator.name} ({evaluator.type})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {actionType === 'webhook' && (
            <Field label="Webhook URL" required hint="Receives a JSON payload with the rule name, trace id, agent, status, input preview, latency, tokens, and cost.">
              <Input
                type="url"
                value={webhookUrl}
                onChange={(event) => setWebhookUrl(event.target.value)}
                placeholder="https://example.internal/hooks/ish"
              />
            </Field>
          )}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium text-fg">Rule enabled</p>
              <p className="text-[11px] text-fg-3">Disabled rules stay in the list but never run.</p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Rule enabled" />
          </div>

          {error && (
            <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
