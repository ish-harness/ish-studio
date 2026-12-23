import { useQuery } from '@tanstack/react-query';
import { BookmarkCheck, Eye, RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { CheckpointItem } from '../../api/types';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input, Select } from '../../components/ui/Input';
import { CopyButton } from '../../components/ui/CopyButton';
import { JsonView } from '../../components/ui/JsonView';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, timeAgo } from '../../lib/format';
import { InlineError, LoadingBlock, QueryError, errorMessage, shortHash } from './shared';

function epoch(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function CheckpointsPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState<CheckpointItem | null>(null);

  const listQuery = useQuery({ queryKey: ['checkpoints'], queryFn: api.checkpoints.list });
  const checkpoints = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const statuses = useMemo(
    () => [...new Set(checkpoints.map((item) => item.status).filter((value): value is string => Boolean(value)))].sort(),
    [checkpoints],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return checkpoints.filter((item) => {
      if (status !== 'all' && item.status !== status) return false;
      if (!q) return true;
      return `${item.run_id} ${item.state_sha256 ?? ''} ${item.status ?? ''}`.toLowerCase().includes(q);
    });
  }, [checkpoints, search, status]);

  const detailQuery = useQuery({
    queryKey: ['checkpoint', selected?.run_id],
    queryFn: () => api.checkpoints.get(selected?.run_id ?? ''),
    enabled: Boolean(selected),
  });

  const shown = detailQuery.data ?? selected;
  const stateValue = shown?.state;

  return (
    <div>
      <PageHeader
        title="Checkpoints"
        description="Persisted runner state for resumable agent runs. Inspect the SHA-256 state hash and the stored state snapshot."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
            <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
          </Button>
        }
      />

      {listQuery.isError ? (
        <QueryError message={`Could not load checkpoints: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading checkpoints…" />
      ) : checkpoints.length === 0 ? (
        <EmptyState
          icon={<BookmarkCheck className="h-4.5 w-4.5" />}
          title="No checkpoints recorded"
          description="Runner checkpoints appear when an agent run persists resumable state."
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search run ID or state hash"
                aria-label="Search checkpoints"
                className="pl-8"
              />
            </div>
            <Select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status" className="w-[170px]">
              <option value="all">All statuses</option>
              {statuses.map((value) => (
                <option key={value} value={value}>
                  {value.replace(/_/g, ' ')}
                </option>
              ))}
            </Select>
            <span className="ml-auto text-[11px] text-fg-3">
              Showing {filtered.length} of {checkpoints.length} checkpoints
            </span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState compact title="No matching checkpoints" description="Adjust the search text or status filter." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((checkpoint) => (
                <Card key={checkpoint.run_id} className="flex min-w-0 flex-col p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                      <BookmarkCheck className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 title={checkpoint.run_id} className="break-all font-mono text-[12px] font-semibold text-fg">
                        {checkpoint.run_id}
                      </h2>
                      <p className="mt-0.5 text-[11px] text-fg-3">
                        rev {checkpoint.revision ?? '—'} · seq {checkpoint.sequence ?? '—'}
                        {checkpoint.created_at ? ` · ${timeAgo(epoch(checkpoint.created_at))}` : ''}
                      </p>
                    </div>
                    <StatusBadge status={checkpoint.status} />
                  </div>

                  <div className="mt-3 min-w-0 rounded-lg border border-line bg-surface-2 px-2.5 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">SHA-256 state hash</p>
                    <div className="mt-0.5 flex items-center gap-1">
                      <code title={checkpoint.state_sha256} className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-2">
                        {shortHash(checkpoint.state_sha256, 16, 8)}
                      </code>
                      {checkpoint.state_sha256 && (
                        <CopyButton text={checkpoint.state_sha256} iconOnly label="Copy full state hash" size="xs" />
                      )}
                    </div>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-fg-3">Updated {formatDateTime(epoch(checkpoint.created_at))}</span>
                    <Button variant="secondary" size="xs" onClick={() => setSelected(checkpoint)}>
                      <Eye className="h-3.5 w-3.5" /> Inspect state
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent
          title={`Checkpoint · ${selected?.run_id ?? ''}`}
          description={
            selected
              ? `${selected.status ?? 'unknown'} · rev ${selected.revision ?? '—'} · seq ${selected.sequence ?? '—'}`
              : undefined
          }
          size="lg"
          footer={
            <>
              {selected?.state_sha256 && <CopyButton text={selected.state_sha256} label="Copy hash" variant="secondary" size="sm" />}
              <Button variant="primary" size="sm" onClick={() => setSelected(null)}>
                Done
              </Button>
            </>
          }
        >
          {detailQuery.isError && (
            <div className="mb-3">
              <InlineError message={`Could not fetch the latest state: ${errorMessage(detailQuery.error)}. Showing the checkpoint from the list.`} />
            </div>
          )}
          {detailQuery.isFetching && <p className="mb-2 text-[11px] text-fg-3">Refreshing latest state…</p>}
          {stateValue != null ? (
            <>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="eyebrow">State snapshot</p>
                <CopyButton text={() => JSON.stringify(stateValue, null, 2)} iconOnly label="Copy state JSON" size="xs" />
              </div>
              <JsonView value={stateValue} maxHeight="55vh" emptyLabel="No state snapshot was stored with this checkpoint." />
            </>
          ) : (
            <EmptyState compact title="No state stored" description="The server returned hash metadata but no state snapshot for this checkpoint." />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
