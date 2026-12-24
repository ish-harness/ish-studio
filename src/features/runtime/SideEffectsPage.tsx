import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, RefreshCw, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { SideEffectIntent } from '../../api/types';
import { toast } from '../../app/store';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime } from '../../lib/format';
import { InlineError, LoadingBlock, QueryError, errorMessage } from './shared';

function needsReconciliation(status?: string | null): boolean {
  return /manualreconciliationrequired|uncertain/i.test(status ?? '');
}

export function SideEffectsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<SideEffectIntent | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState<SideEffectIntent | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const listQuery = useQuery({
    queryKey: ['side-effects'],
    queryFn: api.sideEffects.list,
    refetchInterval: 30000,
  });
  const intents = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const attentionCount = intents.filter((intent) => needsReconciliation(intent.status)).length;

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return intents;
    return intents.filter((intent) =>
      `${intent.status ?? ''} ${intent.tool_name ?? ''} ${intent.intent_id ?? ''} ${intent.step_id ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [intents, filter]);

  const reconcile = async () => {
    if (!reconcileTarget || busy) return;
    setBusy(true);
    setActionError('');
    try {
      await api.sideEffects.reconcile(reconcileTarget.intent_id, 'reconciled');
      toast('Side effect reconciled', {
        description: `${reconcileTarget.tool_name || 'Tool action'} · ${reconcileTarget.intent_id}`,
        tone: 'success',
      });
      setReconcileTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['side-effects'] });
      await queryClient.invalidateQueries({ queryKey: ['shell'] });
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Side Effects"
        description="Durable intents for external tool actions. Review arguments and reconcile actions whose outcome is uncertain."
        actions={
          <>
            {attentionCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2.5 py-1 text-[11px] font-medium text-warn">
                <Zap className="h-3 w-3" /> {attentionCount} need{attentionCount === 1 ? 's' : ''} reconciliation
              </span>
            )}
            <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
              <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      {actionError && (
        <div className="mb-4">
          <InlineError message={actionError} />
        </div>
      )}

      {listQuery.isError ? (
        <QueryError message={`Could not load side effects: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading side-effect intents…" />
      ) : intents.length === 0 ? (
        <EmptyState
          icon={<Zap className="h-4.5 w-4.5" />}
          title="No side-effect intents"
          description="Durable tool actions appear here for review, replay, and reconciliation."
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <Field label="Filter intents" htmlFor="side-effect-filter" className="w-full max-w-sm">
              <Input
                id="side-effect-filter"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter by status, tool, or intent ID"
              />
            </Field>
            <span className="pb-2 text-[11px] text-fg-3">
              Showing {filtered.length} of {intents.length} intents
            </span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState compact title="No matching intents" description={`No side-effect intents match “${filter}”.`} />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {filtered.map((intent) => {
                const attention = needsReconciliation(intent.status);
                return (
                  <Card key={intent.intent_id} className={cn('flex flex-col p-4', attention && 'border-warn/40')}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="break-words text-[13.5px] font-semibold text-fg">{intent.tool_name || 'Tool action'}</h2>
                        <p className="mt-0.5 break-all font-mono text-[10.5px] text-fg-3">
                          {intent.intent_id}
                          {intent.step_id ? ` · ${intent.step_id}` : ''}
                        </p>
                      </div>
                      <StatusBadge status={intent.status} />
                    </div>

                    <dl className="mt-3.5 grid grid-cols-1 gap-3 rounded-xl border border-line bg-surface-2/50 p-3 sm:grid-cols-3">
                      <div className="min-w-0">
                        <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Capability tier</dt>
                        <dd className="mt-0.5 break-words text-[12px] font-medium text-fg">{intent.capability_tier || 'Unknown'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Idempotency key</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-2">{intent.idempotency_key || '—'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Created</dt>
                        <dd className="mt-0.5 break-words text-[12px] text-fg-2">{formatDateTime(intent.created_at)}</dd>
                      </div>
                    </dl>

                    <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setSelected(intent)}>
                        <Eye className="h-3.5 w-3.5" /> Inspect arguments
                      </Button>
                      {attention && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setActionError('');
                            setReconcileTarget(intent);
                          }}
                        >
                          <Zap className="h-3.5 w-3.5" /> Reconcile
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent
          title={`Tool arguments · ${selected?.tool_name || selected?.intent_id || 'Intent'}`}
          description={selected ? `${selected.intent_id} · ${selected.status ?? 'unknown'} · ${formatDateTime(selected.created_at)}` : undefined}
          size="lg"
          footer={
            <Button variant="primary" size="sm" onClick={() => setSelected(null)}>
              Done
            </Button>
          }
        >
          <JsonView value={selected?.arguments} maxHeight="55vh" emptyLabel="No arguments were recorded for this intent." />
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(reconcileTarget)}
        onOpenChange={(open) => {
          if (!open && !busy) setReconcileTarget(null);
        }}
        title="Reconcile side effect?"
        description={
          reconcileTarget
            ? `Mark “${reconcileTarget.tool_name || reconcileTarget.intent_id}” as reconciled. Use this after you confirm what happened on the external system.`
            : undefined
        }
        confirmLabel="Mark reconciled"
        tone="primary"
        busy={busy}
        onConfirm={() => void reconcile()}
      />
    </div>
  );
}
