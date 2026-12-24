import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { ApprovalRequest } from '../../api/types';
import { toast } from '../../app/store';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Textarea } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, timeAgo, truncate } from '../../lib/format';
import { useQueryState } from '../../lib/useQueryState';
import { InlineError, LoadingBlock, MetaItem, QueryError, errorMessage } from './shared';

function toolName(approval: ApprovalRequest): string {
  return approval.payload?.tool_name || approval.payload?.tool || 'Approval request';
}

function approvalArguments(approval: ApprovalRequest): unknown {
  return approval.payload?.arguments ?? approval.payload?.tool_arguments;
}

function isPendingStatus(status?: string | null): boolean {
  return status == null || status === '' || status === 'pending';
}

function statusOrder(approval: ApprovalRequest): number {
  return isPendingStatus(approval.status) ? 0 : 1;
}

export function ApprovalsPage() {
  const queryClient = useQueryClient();
  const [approvalParam, setApprovalParam] = useQueryState<string>('approval', '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const listQuery = useQuery({
    queryKey: ['approvals'],
    queryFn: api.approvals.list,
    refetchInterval: 20000,
  });

  const sorted = useMemo(() => {
    const items = [...(listQuery.data ?? [])];
    items.sort((a, b) => {
      const byStatus = statusOrder(a) - statusOrder(b);
      if (byStatus !== 0) return byStatus;
      return (b.updated_at ?? b.created_at ?? 0) - (a.updated_at ?? a.created_at ?? 0);
    });
    return items;
  }, [listQuery.data]);

  const pending = sorted.filter((item) => isPendingStatus(item.status));
  const activeId = approvalParam || pending[0]?.snapshot_id || sorted[0]?.snapshot_id || '';

  const detailQuery = useQuery({
    queryKey: ['approval', activeId],
    queryFn: () => api.approvals.get(activeId),
    enabled: Boolean(activeId),
  });

  const approval = detailQuery.data ?? sorted.find((item) => item.snapshot_id === activeId);
  const isPending = Boolean(approval) && isPendingStatus(approval?.status);

  useEffect(() => {
    setNote('');
    setError('');
  }, [activeId]);

  const resolve = async (decision: 'approve' | 'reject') => {
    if (!approval || busy) return;
    const trimmed = note.trim();
    if (!trimmed) {
      setError('Add a reviewer note before you approve or reject this request.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.approvals.resolve(approval.snapshot_id, { decision, note: trimmed });
      toast(decision === 'approve' ? 'Request approved' : 'Request rejected', {
        description: `${toolName(approval)} · ${approval.snapshot_id}`,
        tone: 'success',
      });
      const next = sorted.find((item) => item.snapshot_id !== approval.snapshot_id && isPendingStatus(item.status));
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['approval'] });
      await queryClient.invalidateQueries({ queryKey: ['shell'] });
      setNote('');
      setApprovalParam(next?.snapshot_id ?? '');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const payloadEntries = Object.entries(approval?.payload ?? {}).filter(
    ([key]) => !['arguments', 'tool_arguments'].includes(key),
  );

  return (
    <div>
      <PageHeader
        title="Approvals"
        description="Human review for tool actions that pause before they run. A reviewer note is required for every decision."
        actions={
          <>
            <Badge tone={pending.length > 0 ? 'warn' : 'ok'} dot>
              {pending.length} pending
            </Badge>
            <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
              <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      {listQuery.isError ? (
        <QueryError message={`Could not load approvals: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading approval inbox…" />
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-4.5 w-4.5" />}
          title="Inbox is clear"
          description="Approval requests that pause for a human reviewer will appear here."
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(250px,31%)_minmax(0,1fr)]">
          <Card className="p-3">
            <div className="flex items-center justify-between px-1 pb-2">
              <h2 className="text-[13px] font-semibold text-fg">Approval inbox</h2>
              <span className="text-[11px] text-fg-3">{sorted.length} total</span>
            </div>
            <div className="flex max-h-[calc(100vh-280px)] min-h-[180px] flex-col gap-1 overflow-y-auto pr-0.5">
              {sorted.map((item) => {
                const active = item.snapshot_id === activeId;
                return (
                  <button
                    key={item.snapshot_id}
                    type="button"
                    onClick={() => setApprovalParam(item.snapshot_id)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      active ? 'border-accent/40 bg-accent-soft/60' : 'border-transparent hover:border-line hover:bg-surface-2',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-medium text-fg">{toolName(item)}</span>
                      <StatusBadge status={item.status} />
                    </span>
                    <span className="mt-1 block truncate font-mono text-[10.5px] text-fg-3">{item.snapshot_id}</span>
                    <span className="mt-0.5 block text-[10.5px] text-fg-3">
                      {timeAgo(item.updated_at ?? item.created_at)}
                      {typeof item.revision === 'number' ? ` · rev ${item.revision}` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="min-w-0">
            {!approval ? (
              <EmptyState
                icon={<ShieldCheck className="h-4.5 w-4.5" />}
                title="Select an approval request"
                description="Choose a request on the left to review its tool arguments and resolve it."
              />
            ) : (
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
                  <div className="min-w-0">
                    <p className="eyebrow mb-1">Approval request</p>
                    <h2 className="break-words text-[15px] font-semibold text-fg">{toolName(approval)}</h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-fg-3">
                      <span className="break-all">{approval.snapshot_id}</span>
                      <span>rev {approval.revision ?? 1}</span>
                      <span>{formatDateTime(approval.updated_at ?? approval.created_at)}</span>
                    </p>
                  </div>
                  <StatusBadge status={approval.status} />
                </div>

                {detailQuery.isError && (
                  <div className="border-b border-line p-4">
                    <QueryError
                      message={`Could not refresh approval detail: ${errorMessage(detailQuery.error)}`}
                      onRetry={() => void detailQuery.refetch()}
                    />
                  </div>
                )}

                <div className="space-y-4 p-4">
                  {payloadEntries.length > 0 && (
                    <section>
                      <h3 className="eyebrow mb-2">Request summary</h3>
                      <dl className="grid gap-x-4 gap-y-3 rounded-xl border border-line bg-surface-2/50 p-3 sm:grid-cols-2">
                        {payloadEntries.map(([key, value]) => (
                          <MetaItem key={key} label={key.replace(/_/g, ' ')}>
                            {value != null && typeof value === 'object' ? (
                              <span className="break-words font-mono text-[11px]">{truncate(JSON.stringify(value), 180)}</span>
                            ) : (
                              <span className="break-words">{value == null || value === '' ? '—' : String(value)}</span>
                            )}
                          </MetaItem>
                        ))}
                      </dl>
                    </section>
                  )}

                  <section>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="eyebrow">Tool arguments</h3>
                    </div>
                    <JsonView value={approvalArguments(approval)} maxHeight="300px" emptyLabel="No arguments were sent with this request." />
                  </section>

                  {isPending ? (
                    <section className="rounded-xl border border-line bg-surface-2/40 p-3.5">
                      <Field
                        label="Reviewer note"
                        htmlFor="approval-note"
                        required
                        hint="Required. The note is recorded with your decision."
                      >
                        <Textarea
                          id="approval-note"
                          value={note}
                          onChange={(event) => {
                            setNote(event.target.value);
                            if (error) setError('');
                          }}
                          rows={3}
                          placeholder="Why should this tool action be approved or rejected?"
                          disabled={busy}
                        />
                      </Field>
                      {error && (
                        <div className="mt-3">
                          <InlineError message={error} />
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setNote('')} disabled={busy || !note}>
                          Clear note
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => void resolve('reject')} disabled={busy || !note.trim()}>
                          <X className="h-3.5 w-3.5" /> {busy ? 'Working…' : 'Reject'}
                        </Button>
                        <Button variant="primary" size="sm" onClick={() => void resolve('approve')} disabled={busy || !note.trim()}>
                          <Check className="h-3.5 w-3.5" /> {busy ? 'Working…' : 'Approve'}
                        </Button>
                      </div>
                      {!note.trim() && (
                        <p className="mt-2 text-right text-[11px] text-fg-3">Add a reviewer note to enable Approve and Reject.</p>
                      )}
                    </section>
                  ) : (
                    <section className="rounded-xl border border-line bg-surface-2/50 p-3.5">
                      <h3 className="eyebrow mb-2">Decision</h3>
                      <p className="text-[12.5px] leading-relaxed text-fg-2">
                        This request is <span className="font-semibold text-fg">{String(approval.status ?? 'resolved').replace(/_/g, ' ')}</span>
                        {typeof approval.revision === 'number' ? ` at revision ${approval.revision}` : ''}. Resolved
                        requests are read-only.
                      </p>
                      {'decision' in approval && Boolean((approval as Record<string, unknown>).decision) && (
                        <p className="mt-1 text-[12px] text-fg-3">
                          Decision recorded: {String((approval as Record<string, unknown>).decision)}
                          {typeof (approval as Record<string, unknown>).note === 'string' && (approval as Record<string, unknown>).note
                            ? ` — ${String((approval as Record<string, unknown>).note)}`
                            : ''}
                        </p>
                      )}
                    </section>
                  )}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
