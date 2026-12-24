import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Layers, Pencil, Play, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { MaskTestResponse, TenantQuota } from '../../api/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CopyButton } from '../../components/ui/CopyButton';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatCost, formatNumber, formatTokens } from '../../lib/format';
import { uid } from '../../lib/id';
import { InlineError, LoadingBlock, QueryError, errorMessage } from '../runtime/shared';

const SAMPLE_TEXT = `Customer Maya Chen wrote in about order #58231.
Email: maya.chen@example.com
Phone: +1 415 555 0132
API key pasted by mistake: sk-live-4f9a2b7c8d1e6f0a3b5c
Card number: 4111 1111 1111 1111`;

interface PatternRow {
  id: string;
  name: string;
  pattern: string;
  replacement: string;
}

interface QuotaForm {
  tenant: string;
  maxTraces: string;
  maxTokens: string;
  maxCostUsd: string;
  maxRpm: string;
}

const EMPTY_FORM: QuotaForm = { tenant: '', maxTraces: '', maxTokens: '', maxCostUsd: '', maxRpm: '' };

function toFormValue(value?: number | null): string {
  return value == null || Number.isNaN(Number(value)) ? '' : String(value);
}

function UsageBar({
  label,
  used,
  max,
  format,
}: {
  label: string;
  used?: number;
  max?: number;
  format: (value: number) => string;
}) {
  const hasMax = max != null && Number.isFinite(Number(max)) && Number(max) > 0;
  const hasUsed = used != null && Number.isFinite(Number(used));
  const pct = hasMax && hasUsed ? Math.min(100, Math.round((Number(used) / Number(max)) * 100)) : null;
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-fg-3">{label}</span>
        <span className="text-fg-2">
          {hasUsed ? format(Number(used)) : '0'}
          {hasMax ? ` / ${format(Number(max))}` : ''}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3" role="presentation">
        <div
          className={cn('h-full rounded-full transition-[width]', pct != null && pct >= 90 ? 'bg-bad' : 'bg-accent')}
          style={{ width: `${pct ?? 0}%` }}
        />
      </div>
    </div>
  );
}

function QuotaCard({ quota, onEdit }: { quota: TenantQuota; onEdit: () => void }) {
  const hasUsage =
    quota.used_traces != null || quota.used_tokens != null || quota.used_cost_usd != null;
  return (
    <Card className="flex min-w-0 flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Layers className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-[13.5px] font-semibold text-fg">{quota.tenant}</h2>
            <p className="mt-0.5 text-[11px] text-fg-3">Tenant quota</p>
          </div>
        </div>
        <Button variant="ghost" size="xs" onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" /> Edit quota
        </Button>
      </div>

      <dl className="mt-3.5 grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface-2/50 p-3">
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Max traces</dt>
          <dd className="mt-0.5 text-[12.5px] font-medium text-fg">
            {quota.max_traces != null ? formatNumber(quota.max_traces) : 'No limit'}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Max tokens</dt>
          <dd className="mt-0.5 text-[12.5px] font-medium text-fg">
            {quota.max_tokens != null ? formatTokens(quota.max_tokens) : 'No limit'}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Max cost</dt>
          <dd className="mt-0.5 text-[12.5px] font-medium text-fg">
            {quota.max_cost_usd != null ? formatCost(quota.max_cost_usd) : 'No limit'}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Requests / min</dt>
          <dd className="mt-0.5 text-[12.5px] font-medium text-fg">
            {quota.max_requests_per_minute != null ? formatNumber(quota.max_requests_per_minute) : 'No limit'}
          </dd>
        </div>
      </dl>

      {hasUsage && (
        <div className="mt-3.5 space-y-2.5">
          <UsageBar label="Traces used" used={quota.used_traces} max={quota.max_traces} format={formatNumber} />
          <UsageBar label="Tokens used" used={quota.used_tokens} max={quota.max_tokens} format={formatTokens} />
          <UsageBar label="Cost used" used={quota.used_cost_usd} max={quota.max_cost_usd} format={formatCost} />
        </div>
      )}
    </Card>
  );
}

export function QuotasPage() {
  const queryClient = useQueryClient();

  /* ------------------------------ Quotas ------------------------------- */
  const [editOpen, setEditOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<string | null>(null);
  const [form, setForm] = useState<QuotaForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [quotaError, setQuotaError] = useState('');

  const quotasQuery = useQuery({ queryKey: ['quotas'], queryFn: api.quotas.list });
  const quotas = useMemo(
    () => [...(quotasQuery.data ?? [])].sort((a, b) => a.tenant.localeCompare(b.tenant)),
    [quotasQuery.data],
  );

  const openCreate = () => {
    setEditingTenant(null);
    setForm(EMPTY_FORM);
    setSaveError('');
    setEditOpen(true);
  };

  const openEdit = (quota: TenantQuota) => {
    setEditingTenant(quota.tenant);
    setForm({
      tenant: quota.tenant,
      maxTraces: toFormValue(quota.max_traces),
      maxTokens: toFormValue(quota.max_tokens),
      maxCostUsd: toFormValue(quota.max_cost_usd),
      maxRpm: toFormValue(quota.max_requests_per_minute),
    });
    setSaveError('');
    setEditOpen(true);
  };

  const saveQuota = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const tenant = form.tenant.trim();
    if (!tenant) {
      setSaveError('Enter a tenant name.');
      return;
    }
    const parseLimit = (raw: string): number | undefined | null => {
      if (raw.trim() === '') return undefined;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) return null;
      return value;
    };
    const parsed = {
      max_traces: parseLimit(form.maxTraces),
      max_tokens: parseLimit(form.maxTokens),
      max_cost_usd: parseLimit(form.maxCostUsd),
      max_requests_per_minute: parseLimit(form.maxRpm),
    };
    if (Object.values(parsed).some((value) => value === null)) {
      setSaveError('Limits must be empty or non-negative numbers.');
      return;
    }
    const body: Record<string, unknown> = { tenant };
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number') body[key] = value;
    }
    setSaving(true);
    setSaveError('');
    setQuotaError('');
    try {
      await api.quotas.save(body);
      toast(editingTenant ? 'Tenant quota updated' : 'Tenant quota added', { description: tenant, tone: 'success' });
      setEditOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['quotas'] });
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------- Masking tester -------------------------- */
  const [maskText, setMaskText] = useState(SAMPLE_TEXT);
  const [patterns, setPatterns] = useState<PatternRow[]>([]);
  const [maskBusy, setMaskBusy] = useState(false);
  const [maskError, setMaskError] = useState('');
  const [maskResult, setMaskResult] = useState<MaskTestResponse | null>(null);

  const addPattern = () => {
    setPatterns((rows) => [...rows, { id: uid('pat'), name: '', pattern: '', replacement: '' }]);
  };

  const updatePattern = (id: string, field: keyof Omit<PatternRow, 'id'>, value: string) => {
    setPatterns((rows) => rows.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  };

  const removePattern = (id: string) => {
    setPatterns((rows) => rows.filter((row) => row.id !== id));
  };

  const testMask = async (event: FormEvent) => {
    event.preventDefault();
    if (maskBusy) return;
    if (!maskText.trim()) {
      setMaskError('Enter some text to test.');
      return;
    }
    const clean: { name?: string; pattern: string; replacement?: string }[] = [];
    for (let index = 0; index < patterns.length; index++) {
      const row = patterns[index];
      const source = row.pattern.trim();
      if (!source) continue;
      try {
        new RegExp(source);
      } catch (error) {
        setMaskError(`Pattern ${row.name.trim() || `#${index + 1}`} is not a valid regular expression: ${errorMessage(error)}`);
        return;
      }
      clean.push({
        name: row.name.trim() || undefined,
        pattern: source,
        replacement: row.replacement.trim() || undefined,
      });
    }
    setMaskBusy(true);
    setMaskError('');
    try {
      const result = await api.policy.testMask({ text: maskText, ...(clean.length ? { patterns: clean } : {}) });
      setMaskResult(result);
    } catch (error) {
      setMaskResult(null);
      setMaskError(errorMessage(error));
    } finally {
      setMaskBusy(false);
    }
  };

  const changed = maskResult != null && maskResult.masked !== maskText;

  return (
    <div>
      <PageHeader
        title="Quotas & Masking"
        description="Set per-tenant usage limits and preview how sensitive text is redacted before it reaches storage."
      />

      {/* Tenant quotas */}
      <section className="mb-8" aria-labelledby="quotas-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="quotas-heading" className="text-[15px] font-semibold text-fg">
              Tenant quotas
            </h2>
            <p className="mt-0.5 text-xs text-fg-3">Limits on traces, tokens, cost, and request rate for each tenant.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void quotasQuery.refetch()} disabled={quotasQuery.isFetching}>
              <RefreshCw className={cn('h-3.5 w-3.5', quotasQuery.isFetching && 'animate-spin')} /> Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Add quota
            </Button>
          </div>
        </div>

        {quotaError && (
          <div className="mb-3">
            <InlineError message={quotaError} />
          </div>
        )}

        {quotasQuery.isError ? (
          <QueryError message={`Could not load tenant quotas: ${errorMessage(quotasQuery.error)}`} onRetry={() => void quotasQuery.refetch()} />
        ) : quotasQuery.isPending ? (
          <LoadingBlock label="Loading quotas…" />
        ) : quotas.length === 0 ? (
          <EmptyState
            icon={<Layers className="h-4.5 w-4.5" />}
            title="No tenant quotas configured"
            description="Add a quota to cap traces, tokens, cost, and request rate for a tenant."
            action={
              <Button variant="primary" size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> Add quota
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {quotas.map((quota) => (
              <QuotaCard key={quota.tenant} quota={quota} onEdit={() => openEdit(quota)} />
            ))}
          </div>
        )}
      </section>

      {/* Masking tester */}
      <section aria-labelledby="masking-heading">
        <div className="mb-3">
          <h2 id="masking-heading" className="flex items-center gap-2 text-[15px] font-semibold text-fg">
            <ShieldAlert className="h-4 w-4 text-fg-3" /> PII &amp; secret masking
          </h2>
          <p className="mt-0.5 text-xs text-fg-3">
            Send sample text to <code className="font-mono text-fg-2">/api/policy/test-mask</code> to see what would be stored after
            redaction. Add optional custom patterns to test tenant-specific rules.
          </p>
        </div>

        <form onSubmit={testMask} className="space-y-4">
          <Card className="space-y-3 p-4">
            <Field label="Sample text" htmlFor="mask-text" required hint="Paste an email, ticket, or trace payload. Nothing is stored.">
              <Textarea
                id="mask-text"
                value={maskText}
                onChange={(event) => setMaskText(event.target.value)}
                rows={6}
                className="font-mono text-[12px]"
                disabled={maskBusy}
              />
            </Field>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-fg-2">
                  Custom patterns <span className="font-normal text-fg-3">(optional)</span>
                </p>
                <Button variant="secondary" size="xs" onClick={addPattern} disabled={maskBusy}>
                  <Plus className="h-3.5 w-3.5" /> Add pattern
                </Button>
              </div>
              {patterns.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line-strong/70 bg-surface-2/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg-3">
                  No custom patterns. The request tests the server&apos;s built-in masking rules. Add a pattern to test a
                  JavaScript regular expression such as{' '}
                  <code className="font-mono text-fg-2">[A-Z]{2}-\d{4}</code>.
                </p>
              ) : (
                <div className="space-y-2">
                  {patterns.map((row, index) => (
                    <div key={row.id} className="grid gap-2 sm:grid-cols-[1fr_1.3fr_1fr_auto] sm:items-center">
                      <Input
                        value={row.name}
                        onChange={(event) => updatePattern(row.id, 'name', event.target.value)}
                        placeholder={`Name (pattern ${index + 1})`}
                        aria-label={`Pattern ${index + 1} name`}
                        disabled={maskBusy}
                      />
                      <Input
                        value={row.pattern}
                        onChange={(event) => updatePattern(row.id, 'pattern', event.target.value)}
                        placeholder="Regex, e.g. [A-Z]{2}-\d{4}"
                        aria-label={`Pattern ${index + 1} regular expression`}
                        className="font-mono text-[12px]"
                        disabled={maskBusy}
                      />
                      <Input
                        value={row.replacement}
                        onChange={(event) => updatePattern(row.id, 'replacement', event.target.value)}
                        placeholder="Replacement (optional)"
                        aria-label={`Pattern ${index + 1} replacement`}
                        className="font-mono text-[12px]"
                        disabled={maskBusy}
                      />
                      <Button variant="ghost" size="icon-sm" onClick={() => removePattern(row.id)} aria-label={`Remove pattern ${index + 1}`} disabled={maskBusy}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {maskError && <InlineError message={maskError} />}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={maskBusy}>
                <Play className="h-3.5 w-3.5" /> {maskBusy ? 'Testing…' : 'Test mask'}
              </Button>
              {maskResult && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMaskResult(null);
                    setMaskError('');
                  }}
                >
                  Clear result
                </Button>
              )}
            </div>
          </Card>
        </form>

        {maskResult && (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h3 className="text-[13px] font-semibold text-fg">Masked output</h3>
                <div className="flex items-center gap-2">
                  <Badge tone={changed ? 'ok' : 'neutral'} dot>
                    {changed ? 'Redactions applied' : 'No changes'}
                  </Badge>
                  <CopyButton text={maskResult.masked} iconOnly label="Copy masked text" size="xs" />
                </div>
              </div>
              <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words bg-surface-2/50 p-4 font-mono text-[12px] leading-relaxed text-fg-2">
                {maskResult.masked || '(empty output)'}
              </pre>
            </Card>

            <Card className="min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h3 className="text-[13px] font-semibold text-fg">Matches</h3>
                <Badge tone="neutral">{maskResult.matches.length}</Badge>
              </div>
              <div className="max-h-[360px] overflow-y-auto p-3">
                {maskResult.matches.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Check className="h-4 w-4" />}
                    title="No sensitive spans found"
                    description="The masking policy did not match any part of the sample text."
                  />
                ) : (
                  <ul className="flex flex-col gap-2">
                    {maskResult.matches.map((match, index) => (
                      <li key={index} className="rounded-lg border border-line bg-surface-2/50 px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="break-all font-mono text-[12px] font-medium text-fg">{match.match}</code>
                          {match.name && <Badge tone="warn">{match.name}</Badge>}
                          {(match.start != null || match.end != null) && (
                            <span className="ml-auto text-[10.5px] text-fg-3">
                              {match.start != null ? `at ${match.start}` : ''}
                              {match.end != null ? `–${match.end}` : ''}
                            </span>
                          )}
                        </div>
                        {match.pattern && (
                          <p className="mt-1 break-all font-mono text-[10.5px] text-fg-3">{match.pattern}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          </div>
        )}
      </section>

      {/* Add / edit quota dialog */}
      <Dialog open={editOpen} onOpenChange={(open) => !open && !saving && setEditOpen(false)}>
        <DialogContent
          title={editingTenant ? `Edit quota · ${editingTenant}` : 'Add tenant quota'}
          description="Leave a limit empty to apply no limit for that dimension."
          size="md"
          footer={
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" form="quota-form" variant="primary" size="sm" disabled={saving}>
                {saving ? 'Saving…' : 'Save quota'}
              </Button>
            </>
          }
        >
          <form id="quota-form" onSubmit={saveQuota} className="space-y-3.5">
            <Field label="Tenant" htmlFor="quota-tenant" required hint={editingTenant ? 'The tenant identifier is the key for this quota.' : undefined}>
              <Input
                id="quota-tenant"
                value={form.tenant}
                onChange={(event) => setForm((current) => ({ ...current, tenant: event.target.value }))}
                placeholder="default"
                readOnly={Boolean(editingTenant)}
                className={editingTenant ? 'font-mono opacity-80' : 'font-mono'}
                disabled={saving}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Max traces" htmlFor="quota-traces">
                <Input
                  id="quota-traces"
                  type="number"
                  min={0}
                  step={1}
                  value={form.maxTraces}
                  onChange={(event) => setForm((current) => ({ ...current, maxTraces: event.target.value }))}
                  placeholder="No limit"
                  disabled={saving}
                />
              </Field>
              <Field label="Max tokens" htmlFor="quota-tokens">
                <Input
                  id="quota-tokens"
                  type="number"
                  min={0}
                  step={1}
                  value={form.maxTokens}
                  onChange={(event) => setForm((current) => ({ ...current, maxTokens: event.target.value }))}
                  placeholder="No limit"
                  disabled={saving}
                />
              </Field>
              <Field label="Max cost (USD)" htmlFor="quota-cost">
                <Input
                  id="quota-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.maxCostUsd}
                  onChange={(event) => setForm((current) => ({ ...current, maxCostUsd: event.target.value }))}
                  placeholder="No limit"
                  disabled={saving}
                />
              </Field>
              <Field label="Max requests / minute" htmlFor="quota-rpm">
                <Input
                  id="quota-rpm"
                  type="number"
                  min={0}
                  step={1}
                  value={form.maxRpm}
                  onChange={(event) => setForm((current) => ({ ...current, maxRpm: event.target.value }))}
                  placeholder="No limit"
                  disabled={saving}
                />
              </Field>
            </div>
            {saveError && <InlineError message={saveError} />}
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
