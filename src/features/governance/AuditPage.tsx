import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { RefreshCw, ScrollText, Search, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { AuditEntry } from '../../api/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { CopyButton } from '../../components/ui/CopyButton';
import { DataTable } from '../../components/ui/DataTable';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input, Select } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, prettyJson, timeAgo, truncate } from '../../lib/format';
import { LoadingBlock, QueryError, errorMessage, shortHash } from '../runtime/shared';

function detailPreview(entry: AuditEntry): string {
  const value = entry.detail ?? null;
  if (value == null) return '—';
  if (typeof value === 'string') return truncate(value, 140);
  try {
    return truncate(JSON.stringify(value), 140);
  } catch {
    return String(value);
  }
}

function entryId(entry: AuditEntry, index: number): string {
  return String(entry.id || entry.seq || entry.hash || index);
}

function actionTone(action: string): 'accent' | 'ok' | 'warn' | 'bad' | 'info' | 'violet' | 'neutral' {
  const value = action.toLowerCase();
  if (/delete|revoke|reject|fail|deny/.test(value)) return 'bad';
  if (/create|issue|approve|commit|resolve|pass/.test(value)) return 'ok';
  if (/update|rotate|promote|rollback|reconcile/.test(value)) return 'warn';
  if (/auth|login|key/.test(value)) return 'violet';
  return 'accent';
}

function chainLabel(entry: AuditEntry): string {
  if (entry.hash) return shortHash(entry.hash, 8, 6);
  if (entry.prev_hash) return `prev ${shortHash(entry.prev_hash, 8, 6)}`;
  return '—';
}

export function AuditPage() {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [selected, setSelected] = useState<AuditEntry | null>(null);

  const auditQuery = useQuery({
    queryKey: ['audit'],
    queryFn: () => api.audit.list({ limit: 200 }),
  });

  const entries = useMemo(() => {
    const rows = [...(auditQuery.data ?? [])];
    rows.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
    return rows;
  }, [auditQuery.data]);

  const actions = useMemo(
    () => [...new Set(entries.map((entry) => entry.action).filter((value): value is string => Boolean(value)))].sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (!q) return true;
      return `${entry.action ?? ''} ${entry.actor ?? ''} ${entry.resource ?? ''} ${entry.hash ?? ''} ${detailPreview(entry)}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, actionFilter, search]);

  const columns = useMemo<ColumnDef<AuditEntry, any>[]>(
    () => [
      {
        id: 'time',
        header: 'Time',
        accessorFn: (entry) => entry.timestamp ?? 0,
        size: 148,
        cell: ({ row }) => (
          <span title={formatDateTime(row.original.timestamp)} className="text-[11.5px] text-fg-2">
            {formatDateTime(row.original.timestamp)}
          </span>
        ),
      },
      {
        id: 'actor',
        header: 'Actor',
        accessorFn: (entry) => entry.actor ?? '',
        size: 128,
        cell: ({ row }) => <span className="text-[12px] text-fg">{row.original.actor || '—'}</span>,
      },
      {
        id: 'action',
        header: 'Action',
        accessorFn: (entry) => entry.action ?? '',
        size: 170,
        cell: ({ row }) => <Badge tone={actionTone(row.original.action ?? '')}>{row.original.action || 'event'}</Badge>,
      },
      {
        id: 'resource',
        header: 'Resource',
        accessorFn: (entry) => entry.resource ?? '',
        size: 160,
        cell: ({ row }) => (
          <span className="font-mono text-[11.5px] text-fg-2" title={row.original.resource}>
            {row.original.resource ? shortHash(row.original.resource, 28, 6) : '—'}
          </span>
        ),
      },
      {
        id: 'detail',
        header: 'Detail',
        accessorFn: (entry) => detailPreview(entry),
        cell: ({ row }) => (
          <span className="text-[11.5px] text-fg-3" title={detailPreview(row.original)}>
            {detailPreview(row.original)}
          </span>
        ),
      },
      {
        id: 'hash',
        header: 'Hash',
        accessorFn: (entry) => entry.hash ?? '',
        size: 150,
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1">
            <span className="font-mono text-[11px] text-fg-3" title={row.original.hash ?? row.original.prev_hash ?? ''}>
              {chainLabel(row.original)}
            </span>
            {row.original.hash && (
              <span onClick={(event) => event.stopPropagation()}>
                <CopyButton text={row.original.hash} iconOnly label="Copy entry hash" size="xs" />
              </span>
            )}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div>
      <PageHeader
        title="Audit Logs"
        description="Hash-chained record of governance and security events. Each entry stores the previous hash so gaps or edits are detectable."
        actions={
          <>
            <Badge tone="neutral">{entries.length} entries</Badge>
            <Button variant="secondary" size="sm" onClick={() => void auditQuery.refetch()} disabled={auditQuery.isFetching}>
              <RefreshCw className={cn('h-3.5 w-3.5', auditQuery.isFetching && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-fg-3">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
        <p>
          Entries are linked by hash chains. Each row stores <code className="font-mono text-fg-2">prev_hash</code> and{' '}
          <code className="font-mono text-fg-2">hash</code>; open an entry to inspect the full record. Time is shown in your local timezone.
        </p>
      </div>

      {auditQuery.isError ? (
        <QueryError message={`Could not load audit logs: ${errorMessage(auditQuery.error)}`} onRetry={() => void auditQuery.refetch()} />
      ) : auditQuery.isPending ? (
        <LoadingBlock label="Loading audit logs…" />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-4.5 w-4.5" />}
          title="No audit entries"
          description="Security and governance events such as key changes, approvals, and policy edits appear here."
        />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search actor, action, resource, hash"
                aria-label="Search audit entries"
                className="pl-8"
              />
            </div>
            <Select
              value={actionFilter}
              onChange={(event) => setActionFilter(event.target.value)}
              aria-label="Filter by action"
              className="w-[190px]"
            >
              <option value="all">All actions</option>
              {actions.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </Select>
            <span className="ml-auto text-[11px] text-fg-3">
              Showing {filtered.length} of {entries.length} entries
            </span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState compact title="No matching audit entries" description="Try a different search term or action filter." />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block">
                <DataTable
                  data={filtered}
                  columns={columns}
                  getRowId={(entry, index) => entryId(entry, index)}
                  onRowClick={(entry) => setSelected(entry)}
                  maxHeight="calc(100vh - 330px)"
                  estimateRowHeight={44}
                  ariaLabel="Audit log entries"
                  empty="No audit entries."
                />
              </div>

              {/* Mobile cards */}
              <div className="flex flex-col gap-2.5 md:hidden">
                {filtered.map((entry, index) => (
                  <button
                    key={entryId(entry, index)}
                    type="button"
                    onClick={() => setSelected(entry)}
                    className="rounded-xl border border-line bg-surface p-3.5 text-left shadow-card transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone={actionTone(entry.action ?? '')}>{entry.action || 'event'}</Badge>
                      <span className="text-[10.5px] text-fg-3">{timeAgo(entry.timestamp)}</span>
                    </div>
                    <p className="mt-2 break-words text-[12px] text-fg-2">
                      <span className="font-medium text-fg">{entry.actor || 'system'}</span>
                      {entry.resource ? (
                        <>
                          {' → '}
                          <span className="break-all font-mono text-[11px]">{entry.resource}</span>
                        </>
                      ) : null}
                    </p>
                    <p className="mt-1 break-words text-[11.5px] leading-relaxed text-fg-3">{detailPreview(entry)}</p>
                    <p className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-fg-3">
                      <span>{formatDateTime(entry.timestamp)}</span>
                      <span className="truncate font-mono">{chainLabel(entry)}</span>
                    </p>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent
          title="Audit entry"
          description={
            selected
              ? `${selected.action || 'event'} · ${selected.actor || 'system'} · ${formatDateTime(selected.timestamp)}`
              : undefined
          }
          size="lg"
          footer={
            <>
              {selected && <CopyButton text={prettyJson(selected)} label="Copy JSON" variant="secondary" size="sm" />}
              <Button variant="primary" size="sm" onClick={() => setSelected(null)}>
                Done
              </Button>
            </>
          }
        >
          {selected && (
            <div className="space-y-3">
              <div className="grid gap-2 rounded-xl border border-line bg-surface-2/50 p-3 text-[11.5px] sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Entry hash</p>
                  <p className="mt-0.5 break-all font-mono text-fg-2">{selected.hash || '—'}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Previous hash</p>
                  <p className="mt-0.5 break-all font-mono text-fg-2">{selected.prev_hash || '—'}</p>
                </div>
              </div>
              <JsonView value={selected} maxHeight="50vh" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
