import { Cpu, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useRepoList } from '../../api/studio/hooks';
import { modelConfigsRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { ModelConfig } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { timeAgo } from '../../lib/format';
import { uid } from '../../lib/id';

const PROVIDER_OPTIONS: { value: ModelConfig['provider']; label: string }[] = [
  { value: 'mock', label: 'Local mock' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'custom', label: 'OpenAI-compatible (custom)' },
];

const PROVIDER_META: Record<ModelConfig['provider'], { label: string; tone: BadgeTone; example: string; baseUrl: string }> = {
  mock: { label: 'Local mock', tone: 'neutral', example: 'mock', baseUrl: 'Not used' },
  openai: { label: 'OpenAI', tone: 'ok', example: 'gpt-4o, gpt-4o-mini', baseUrl: 'Leave empty for the default endpoint' },
  anthropic: { label: 'Anthropic', tone: 'warn', example: 'claude-3-7-sonnet-latest', baseUrl: 'Leave empty for the default endpoint' },
  gemini: { label: 'Gemini', tone: 'info', example: 'gemini-2.5-pro', baseUrl: 'Leave empty for the default endpoint' },
  custom: { label: 'OpenAI-compatible', tone: 'violet', example: 'llama3.1:8b (Ollama, vLLM)', baseUrl: 'Required for self-hosted endpoints' },
};

interface ConfigFormState {
  name: string;
  provider: ModelConfig['provider'];
  model: string;
  baseUrl: string;
  temperature: string;
  maxTokens: string;
  notes: string;
}

const EMPTY_FORM: ConfigFormState = {
  name: '',
  provider: 'openai',
  model: '',
  baseUrl: '',
  temperature: '0.2',
  maxTokens: '',
  notes: '',
};

function toForm(config?: ModelConfig | null): ConfigFormState {
  if (!config) return { ...EMPTY_FORM };
  return {
    name: config.name,
    provider: config.provider,
    model: config.model,
    baseUrl: config.baseUrl ?? '',
    temperature: config.temperature != null ? String(config.temperature) : '',
    maxTokens: config.maxTokens != null ? String(config.maxTokens) : '',
    notes: config.notes ?? '',
  };
}

function ModelConfigCard({ config, onEdit, onDelete }: { config: ModelConfig; onEdit: () => void; onDelete: () => void }) {
  const meta = PROVIDER_META[config.provider] ?? PROVIDER_META.custom;
  return (
    <Card className="flex min-w-0 flex-col p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Cpu className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[13px] font-semibold text-fg">{config.name}</h3>
            <Badge tone={meta.tone}>{meta.label}</Badge>
          </div>
          <p className="mt-0.5 truncate font-mono text-[11.5px] text-fg-2" title={config.model}>
            {config.model}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Edit ${config.name}`} title="Edit">
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`Delete ${config.name}`} title="Delete">
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-3 space-y-1.5 text-[11.5px]">
        {config.baseUrl && (
          <p className="flex items-baseline gap-2">
            <span className="w-[74px] shrink-0 text-fg-3">Base URL</span>
            <code className="min-w-0 truncate font-mono text-fg-2" title={config.baseUrl}>
              {config.baseUrl}
            </code>
          </p>
        )}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {config.temperature != null && <Badge tone="neutral">temperature {config.temperature}</Badge>}
          {config.maxTokens != null && <Badge tone="neutral">max {config.maxTokens} tokens</Badge>}
          {config.temperature == null && config.maxTokens == null && <span className="text-fg-3">Provider defaults</span>}
        </div>
        {config.notes && <p className="pt-1 text-[12px] leading-relaxed text-fg-3">{config.notes}</p>}
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[10.5px] text-fg-3">
        <span className="font-mono">{config.id}</span>
        <span>Added {timeAgo(config.createdAt / 1000)}</span>
      </div>
    </Card>
  );
}

export function ModelConfigsPage() {
  const { items: configs, loading } = useRepoList(modelConfigsRepo);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ModelConfig | null>(null);
  const [form, setForm] = useState<ConfigFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ModelConfig | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const sorted = useMemo(() => [...configs].sort((a, b) => a.name.localeCompare(b.name)), [configs]);

  const openNew = () => {
    setEditing(null);
    setForm(toForm(null));
    setFormOpen(true);
  };

  const openEdit = (config: ModelConfig) => {
    setEditing(config);
    setForm(toForm(config));
    setFormOpen(true);
  };

  const loadStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSeeding(false);
    }
  };

  const save = async () => {
    const name = form.name.trim();
    if (!name) {
      toast('Enter a name for this configuration', { tone: 'error' });
      return;
    }
    const modelName = form.model.trim() || (form.provider === 'mock' ? 'mock' : '');
    if (!modelName) {
      toast('Enter a model name', { description: 'Use the model identifier your provider expects.', tone: 'error' });
      return;
    }
    setSaving(true);
    try {
      const temperature = Number(form.temperature);
      const maxTokens = Number(form.maxTokens);
      const record: ModelConfig = {
        id: editing?.id ?? uid('mc'),
        name,
        provider: form.provider,
        model: modelName,
        baseUrl: form.baseUrl.trim() || undefined,
        temperature: form.temperature !== '' && Number.isFinite(temperature) ? temperature : undefined,
        maxTokens: form.maxTokens !== '' && Number.isFinite(maxTokens) && maxTokens > 0 ? Math.round(maxTokens) : undefined,
        notes: form.notes.trim() || undefined,
        createdAt: editing?.createdAt ?? Date.now(),
      };
      await modelConfigsRepo.put(record);
      setFormOpen(false);
      toast(editing ? 'Model config updated' : 'Model config created', { tone: 'success' });
    } catch (err) {
      toast('Could not save model config', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await modelConfigsRepo.remove(deleteTarget.id);
      setDeleteTarget(null);
      toast('Model config deleted');
    } catch (err) {
      toast('Could not delete model config', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="min-w-0">
      <PageHeader
        title="Model Configs"
        description="Reusable provider, model, and parameter presets for the Playground and dataset experiments."
        actions={
          <Button variant="primary" onClick={openNew}>
            <Plus className="h-4 w-4" /> New model config
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner label="Loading model configs…" />
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={<Cpu className="h-4 w-4" />}
          title="No model configs yet"
          description="Save presets for the providers and models you use. Presets fill in the provider, model, and parameters in the Playground and dataset runner."
          action={
            <>
              <Button variant="primary" onClick={openNew}>
                <Plus className="h-4 w-4" /> New model config
              </Button>
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            </>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((config) => (
            <ModelConfigCard key={config.id} config={config} onEdit={() => openEdit(config)} onDelete={() => setDeleteTarget(config)} />
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0 p-4">
          <h2 className="text-[13px] font-semibold text-fg">How presets are used</h2>
          <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-fg-2">
            <li className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>Presets live in this browser only. They store provider, model, and sampling settings — never API keys.</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>
                Model calls go through ish-server (<code className="font-mono text-fg-2">POST /api/decide</code>). Add provider keys on the server or pass a
                request key from the Playground.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>Use the local mock provider to try prompts, evaluators, and experiments without external calls.</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>Open Playground → Dataset runner to run an experiment with one of these presets.</span>
            </li>
          </ul>
        </Card>

        <Card className="min-w-0 p-4">
          <h2 className="text-[13px] font-semibold text-fg">Provider reference</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Example model names</th>
                  <th>Base URL</th>
                </tr>
              </thead>
              <tbody>
                {PROVIDER_OPTIONS.map((option) => {
                  const meta = PROVIDER_META[option.value];
                  return (
                    <tr key={option.value}>
                      <td>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                      <td className="font-mono text-[11.5px]">{meta.example}</td>
                      <td className="text-[11.5px] text-fg-3">{meta.baseUrl}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent
          title={editing ? 'Edit model config' : 'New model config'}
          description="Presets are stored locally and fill in the Playground and dataset runner."
          size="md"
          footer={
            <>
              <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void save()} disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create config'}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="mc-name" required>
                <Input
                  id="mc-name"
                  autoFocus
                  value={form.name}
                  onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  placeholder="GPT-4o"
                />
              </Field>
              <Field label="Provider" htmlFor="mc-provider">
                <Select
                  id="mc-provider"
                  value={form.provider}
                  onChange={(event) => setForm((prev) => ({ ...prev, provider: event.target.value as ModelConfig['provider'] }))}
                  className="w-full"
                >
                  {PROVIDER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Model" htmlFor="mc-model" required hint={form.provider === 'mock' ? 'The local mock provider ignores the model name.' : PROVIDER_META[form.provider].example}>
              <Input
                id="mc-model"
                value={form.model}
                onChange={(event) => setForm((prev) => ({ ...prev, model: event.target.value }))}
                placeholder={PROVIDER_META[form.provider].example.split(',')[0] ?? 'model-name'}
              />
            </Field>
            <Field
              label="Base URL"
              htmlFor="mc-base-url"
              hint={form.provider === 'custom' ? 'Required: OpenAI-compatible endpoint root, for example http://127.0.0.1:11434/v1.' : 'Optional. Leave empty to use the provider default endpoint.'}
            >
              <Input
                id="mc-base-url"
                value={form.baseUrl}
                onChange={(event) => setForm((prev) => ({ ...prev, baseUrl: event.target.value }))}
                placeholder={form.provider === 'custom' ? 'http://127.0.0.1:11434/v1' : 'https://…'}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Temperature" htmlFor="mc-temperature">
                <Input
                  id="mc-temperature"
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={form.temperature}
                  onChange={(event) => setForm((prev) => ({ ...prev, temperature: event.target.value }))}
                  placeholder="Provider default"
                />
              </Field>
              <Field label="Max tokens" htmlFor="mc-max-tokens">
                <Input
                  id="mc-max-tokens"
                  type="number"
                  min={1}
                  step={1}
                  value={form.maxTokens}
                  onChange={(event) => setForm((prev) => ({ ...prev, maxTokens: event.target.value }))}
                  placeholder="Provider default"
                />
              </Field>
            </div>
            <Field label="Notes" htmlFor="mc-notes">
              <Textarea
                id="mc-notes"
                rows={2}
                value={form.notes}
                onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
                placeholder="When to use this model, cost notes, or quirks"
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete model config'}
        description="This preset is removed from this browser. Existing experiments keep the model they ran with."
        confirmLabel="Delete config"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
