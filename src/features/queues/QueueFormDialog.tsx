import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Switch } from '../../components/ui/Checkbox';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { toast } from '../../app/store';
import { uid } from '../../lib/id';
import { queuesRepo } from '../../api/studio/repos';
import type { AnnotationQueue, RubricField } from '../../api/studio/types';

interface EditableField {
  id: string;
  name: string;
  type: RubricField['type'];
  required: boolean;
  min: string;
  max: string;
  options: string;
}

const FIELD_TYPES: { value: RubricField['type']; label: string }[] = [
  { value: 'numeric', label: 'Numeric scale' },
  { value: 'categorical', label: 'Categorical tags' },
  { value: 'boolean', label: 'Pass / fail' },
  { value: 'text', label: 'Free text' },
];

function toEditable(field: RubricField): EditableField {
  return {
    id: field.id,
    name: field.name,
    type: field.type,
    required: Boolean(field.required),
    min: String(field.min ?? 1),
    max: String(field.max ?? 5),
    options: (field.options ?? []).join(', '),
  };
}

function blankField(): EditableField {
  return { id: uid('rf'), name: '', type: 'numeric', required: false, min: '1', max: '5', options: '' };
}

function fromEditable(field: EditableField): RubricField | null {
  const name = field.name.trim();
  if (!name) return null;
  const base: RubricField = { id: field.id, name, type: field.type, required: field.required };
  if (field.type === 'numeric') {
    const min = Number(field.min);
    const max = Number(field.max);
    base.min = Number.isFinite(min) ? min : 1;
    base.max = Number.isFinite(max) && max > (base.min ?? 1) ? max : (base.min ?? 1) + 4;
  }
  if (field.type === 'categorical') {
    const options = field.options
      .split(',')
      .map((option) => option.trim())
      .filter(Boolean);
    base.options = options.length ? options : ['good', 'bad'];
  }
  return base;
}

export interface QueueFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  queue?: AnnotationQueue | null;
  onSaved: (queue: AnnotationQueue) => void;
}

/** Create or edit an annotation queue and its feedback rubric. */
export function QueueFormDialog({ open, onOpenChange, queue, onSaved }: QueueFormDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<AnnotationQueue['mode']>('single');
  const [blind, setBlind] = useState(true);
  const [fields, setFields] = useState<EditableField[]>([blankField()]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(queue?.name ?? '');
    setDescription(queue?.description ?? '');
    setMode(queue?.mode ?? 'single');
    setBlind(queue?.blind ?? true);
    setFields(queue?.rubric?.length ? queue.rubric.map(toEditable) : [blankField()]);
    setError('');
    setBusy(false);
  }, [open, queue]);

  const updateField = (id: string, patch: Partial<EditableField>) => {
    setFields((current) => current.map((field) => (field.id === id ? { ...field, ...patch } : field)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the queue a name.');
      return;
    }
    const rubric = fields.map(fromEditable).filter((field): field is RubricField => field !== null);
    if (!rubric.length) {
      setError('Add at least one rubric field with a name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const now = Date.now();
      const saved: AnnotationQueue = {
        id: queue?.id ?? uid('queue'),
        name: trimmed,
        description: description.trim(),
        mode,
        blind: mode === 'pairwise' ? blind : undefined,
        rubric,
        createdAt: queue?.createdAt ?? now,
      };
      await queuesRepo.put(saved);
      toast(queue ? 'Queue updated' : 'Queue created', { tone: 'success' });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the queue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={queue ? 'Edit annotation queue' : 'New annotation queue'}
        description="Choose what to review and which rubric fields reviewers must fill in."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="queue-form" disabled={busy}>
              {busy ? 'Saving…' : queue ? 'Save queue' : 'Create queue'}
            </Button>
          </>
        }
      >
        <form id="queue-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required>
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Support reply QA" autoFocus />
            </Field>
            <Field label="Review mode">
              <Select value={mode} onChange={(event) => setMode(event.target.value as AnnotationQueue['mode'])} className="w-full">
                <option value="single">Single run</option>
                <option value="thread">Thread (full transcript)</option>
                <option value="pairwise">Pairwise (A/B vote)</option>
              </Select>
            </Field>
          </div>
          <Field label="Description">
            <Textarea
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What should reviewers focus on?"
            />
          </Field>
          {mode === 'pairwise' && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-fg">Blind mode</p>
                <p className="text-[11px] text-fg-3">Reviewers see Response A and Response B without source details.</p>
              </div>
              <Switch checked={blind} onCheckedChange={setBlind} aria-label="Blind mode" />
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-fg">Feedback rubric</p>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => setFields((current) => [...current, blankField()])}
                className="gap-1"
              >
                <Plus className="h-3.5 w-3.5" /> Add field
              </Button>
            </div>
            <div className="space-y-2.5">
              {fields.map((field, index) => (
                <div key={field.id} className="rounded-xl border border-line bg-surface-2/60 p-3">
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_170px_auto_auto] sm:items-end">
                    <Field label={`Field ${index + 1} name`}>
                      <Input
                        value={field.name}
                        onChange={(event) => updateField(field.id, { name: event.target.value })}
                        placeholder="e.g. Correctness"
                      />
                    </Field>
                    <Field label="Type">
                      <Select
                        value={field.type}
                        onChange={(event) => updateField(field.id, { type: event.target.value as RubricField['type'] })}
                        className="w-full"
                      >
                        {FIELD_TYPES.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="flex h-9 items-center gap-2 pb-0">
                      <Switch
                        checked={field.required}
                        onCheckedChange={(checked) => updateField(field.id, { required: checked })}
                        aria-label={`Require ${field.name || 'field'}`}
                      />
                      <span className="text-[11px] text-fg-2">Required</span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove field ${index + 1}`}
                      onClick={() => setFields((current) => current.filter((entry) => entry.id !== field.id))}
                      disabled={fields.length <= 1}
                      className="text-fg-3 hover:text-bad"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {field.type === 'numeric' && (
                    <div className="mt-2.5 grid max-w-xs grid-cols-2 gap-2">
                      <Field label="Minimum">
                        <Input type="number" value={field.min} onChange={(event) => updateField(field.id, { min: event.target.value })} />
                      </Field>
                      <Field label="Maximum">
                        <Input type="number" value={field.max} onChange={(event) => updateField(field.id, { max: event.target.value })} />
                      </Field>
                    </div>
                  )}
                  {field.type === 'categorical' && (
                    <div className="mt-2.5">
                      <Field label="Options" hint="Separate options with commas.">
                        <Input
                          value={field.options}
                          onChange={(event) => updateField(field.id, { options: event.target.value })}
                          placeholder="empathetic, neutral, too terse"
                        />
                      </Field>
                    </div>
                  )}
                  {field.type === 'text' && (
                    <p className="mt-2 text-[11px] text-fg-3">Reviewers get a free-text box. Use the notes box for general comments.</p>
                  )}
                </div>
              ))}
            </div>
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
