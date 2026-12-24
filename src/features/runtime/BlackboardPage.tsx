import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Braces, Eye, LayoutGrid, Pencil, Plus, RefreshCw, Save, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { BlackboardEntry } from '../../api/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CopyButton } from '../../components/ui/CopyButton';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Textarea } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, prettyJson, truncate } from '../../lib/format';
import { InlineError, LoadingBlock, QueryError, errorMessage } from './shared';

function valuePreview(value: unknown): string {
  if (typeof value === 'string') return truncate(value, 220);
  try {
    return truncate(JSON.stringify(value), 220);
  } catch {
    return String(value);
  }
}

function formattedValue(value: unknown): string {
  if (typeof value === 'string') return value;
  const text = prettyJson(value);
  return text || String(value ?? '');
}

export function BlackboardPage() {
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLDivElement>(null);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [valueText, setValueText] = useState('');
  const [expectedRev, setExpectedRev] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [pageError, setPageError] = useState('');
  const [selected, setSelected] = useState<BlackboardEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BlackboardEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const listQuery = useQuery({
    queryKey: ['blackboard', debouncedSearch],
    queryFn: () => api.blackboard.list(debouncedSearch),
  });
  const entries = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const resetForm = () => {
    setEditingKey(null);
    setKey('');
    setValueText('');
    setExpectedRev('');
    setFormError('');
  };

  const startEdit = (entry: BlackboardEntry) => {
    setEditingKey(entry.key);
    setKey(entry.key);
    setValueText(typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value, null, 2));
    setExpectedRev(String(entry.revision));
    setFormError('');
    setPageError('');
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  const formatJson = () => {
    try {
      const parsed = JSON.parse(valueText);
      setValueText(JSON.stringify(parsed, null, 2));
      setFormError('');
    } catch (error) {
      setFormError(`Not valid JSON: ${errorMessage(error)}`);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmedKey = key.trim();
    if (!trimmedKey) {
      setFormError('Enter a key.');
      return;
    }
    if (!valueText.trim()) {
      setFormError('Enter a JSON or text value.');
      return;
    }
    let value: unknown;
    try {
      value = JSON.parse(valueText);
    } catch {
      value = valueText;
    }
    let rev: number | undefined;
    if (expectedRev.trim() !== '') {
      rev = Number(expectedRev);
      if (!Number.isFinite(rev) || rev < 0) {
        setFormError('Expected revision must be a non-negative number.');
        return;
      }
    }
    setBusy(true);
    setFormError('');
    try {
      await api.blackboard.save({
        key: trimmedKey,
        value,
        author: 'studio',
        expected_rev: rev,
      });
      toast(editingKey ? 'Blackboard entry updated' : 'Blackboard entry saved', {
        description: trimmedKey,
        tone: 'success',
      });
      resetForm();
      await queryClient.invalidateQueries({ queryKey: ['blackboard'] });
    } catch (error) {
      const message = errorMessage(error);
      setFormError(
        /409|conflict|revision|stale/i.test(message)
          ? `Revision conflict — ${message}. Another writer changed this key. Copy your value, reload the entry, merge the changes, and save again.`
          : message,
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setPageError('');
    try {
      await api.blackboard.remove(deleteTarget.key);
      toast('Blackboard key deleted', { description: deleteTarget.key, tone: 'success' });
      if (editingKey === deleteTarget.key) resetForm();
      if (selected?.key === deleteTarget.key) setSelected(null);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['blackboard'] });
    } catch (error) {
      setPageError(`Could not delete ${deleteTarget.key}: ${errorMessage(error)}`);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Blackboard"
        description="Shared state for agents and tools. Updates use an expected revision for compare-and-swap so concurrent writers never overwrite each other silently."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
            <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
          </Button>
        }
      />

      <div ref={formRef}>
        <Card className="mb-4 p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
                <Braces className="h-4 w-4 text-fg-3" />
                {editingKey ? (
                  <>
                    Edit <span className="break-all font-mono text-[12.5px]">{editingKey}</span>
                  </>
                ) : (
                  'New entry'
                )}
              </h2>
              <p className="mt-0.5 text-xs text-fg-3">
                Valid JSON is stored as structured data. Any other text is stored as a plain string.
              </p>
            </div>
            {editingKey && (
              <Badge tone="warn">Compare-and-swap · expected rev {expectedRev || '—'}</Badge>
            )}
          </div>

          <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
            <Field label="Key" htmlFor="bb-key" required hint={editingKey ? 'Keys cannot be renamed. Delete and recreate the key to change it.' : 'Example: customer.context'}>
              <Input
                id="bb-key"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="e.g. customer.context"
                readOnly={Boolean(editingKey)}
                className={editingKey ? 'font-mono opacity-80' : 'font-mono'}
                disabled={busy}
              />
            </Field>

            <Field label="Expected revision" htmlFor="bb-rev" hint="Optional. Set it to the revision you last read to prevent lost updates.">
              <Input
                id="bb-rev"
                type="number"
                min={0}
                step={1}
                value={expectedRev}
                onChange={(event) => setExpectedRev(event.target.value)}
                placeholder={editingKey ? '' : 'Optional CAS check'}
                disabled={busy}
              />
            </Field>

            <Field label={editingKey ? 'JSON or text value' : 'JSON or text value'} htmlFor="bb-value" required className="md:col-span-2">
              <Textarea
                id="bb-value"
                value={valueText}
                onChange={(event) => setValueText(event.target.value)}
                rows={4}
                placeholder='{"status":"ready"}'
                className="font-mono text-[12px]"
                disabled={busy}
              />
            </Field>

            {formError && (
              <div className="md:col-span-2">
                <InlineError message={formError} />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 md:col-span-2">
              <Button type="submit" variant="primary" size="sm" disabled={busy}>
                <Save className="h-3.5 w-3.5" /> {busy ? 'Saving…' : editingKey ? 'Save changes' : 'Save value'}
              </Button>
              <Button variant="secondary" size="sm" onClick={formatJson} disabled={busy || !valueText.trim()}>
                <Braces className="h-3.5 w-3.5" /> Format JSON
              </Button>
              {editingKey && (
                <Button variant="ghost" size="sm" onClick={resetForm} disabled={busy}>
                  <X className="h-3.5 w-3.5" /> Cancel edit
                </Button>
              )}
              <span className="ml-auto hidden text-[11px] text-fg-3 sm:inline">Validate JSON before saving to avoid storing plain text.</span>
            </div>
          </form>
        </Card>
      </div>

      {pageError && (
        <div className="mb-4">
          <InlineError message={pageError} />
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search keys and values"
            aria-label="Search Blackboard entries"
            className="pl-8"
          />
        </div>
        <span className="ml-auto text-[11px] text-fg-3">
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          {debouncedSearch ? ` matching “${debouncedSearch}”` : ''}
        </span>
      </div>

      {listQuery.isError ? (
        <QueryError message={`Could not load Blackboard entries: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading Blackboard…" />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<LayoutGrid className="h-4.5 w-4.5" />}
          title={debouncedSearch ? 'No matching entries' : 'No Blackboard values'}
          description={
            debouncedSearch
              ? `No keys or values match “${debouncedSearch}”.`
              : 'Store shared context as JSON or text. Use the expected revision field to guard updates from concurrent writes.'
          }
          action={
            !debouncedSearch ? (
              <Button variant="primary" size="sm" onClick={() => formRef.current?.querySelector('input')?.focus()}>
                <Plus className="h-3.5 w-3.5" /> Add first entry
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {entries.map((entry) => (
            <Card key={entry.key} className="p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-all font-mono text-[12.5px] font-semibold text-fg">{entry.key}</h3>
                    <Badge tone="accent">rev {entry.revision}</Badge>
                  </div>
                  <pre className="mt-2 max-h-24 overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[11.5px] leading-relaxed text-fg-2">
                    {valuePreview(entry.value)}
                  </pre>
                  <p className="mt-1.5 text-[11px] text-fg-3">
                    {entry.author || 'Studio'} · {formatDateTime(entry.timestamp)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button variant="secondary" size="xs" onClick={() => setSelected(entry)}>
                    <Eye className="h-3.5 w-3.5" /> Inspect value
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => startEdit(entry)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button variant="danger-ghost" size="xs" onClick={() => setDeleteTarget(entry)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent
          title={
            <span className="break-all">
              Blackboard value · <span className="font-mono">{selected?.key}</span>
            </span>
          }
          description={selected ? `Revision ${selected.revision} · ${selected.author || 'Studio'} · ${formatDateTime(selected.timestamp)}` : undefined}
          size="lg"
          footer={
            <>
              {selected && <CopyButton text={formattedValue(selected.value)} label="Copy value" variant="secondary" size="sm" />}
              <Button variant="primary" size="sm" onClick={() => setSelected(null)}>
                Done
              </Button>
            </>
          }
        >
          {selected && <JsonView value={selected.value} maxHeight="55vh" emptyLabel="This entry has no value." />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        title="Delete Blackboard key?"
        description={
          deleteTarget
            ? `Delete “${deleteTarget.key}” at revision ${deleteTarget.revision}. Agents that read this key will no longer find it. This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete key"
        busy={deleting}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
