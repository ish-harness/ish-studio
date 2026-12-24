import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Activity, ArrowUpRight, MessageSquare, RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { ChatMessage, TraceSummary } from '../../api/types';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, SectionHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { Markdown } from '../../components/ui/Markdown';
import { Spinner } from '../../components/ui/Spinner';
import { useQueryState } from '../../lib/useQueryState';
import { cn } from '../../lib/cn';
import { formatDateTime, timeAgo } from '../../lib/format';

/** Match a user message to the trace that recorded it (same prompt, nearest time). */
function traceForMessage(message: ChatMessage, traces: TraceSummary[]): TraceSummary | null {
  if (message.role !== 'user') return null;
  const candidates = traces.filter((trace) => trace.input_prompt === message.content);
  if (!candidates.length) return null;
  return candidates.reduce((best, item) =>
    Math.abs((item.start_time ?? 0) - (message.created_at ?? 0)) <
    Math.abs((best.start_time ?? 0) - (message.created_at ?? 0))
      ? item
      : best,
  );
}

function ThreadMessage({
  message,
  linkedTrace,
  onInspect,
}: {
  message: ChatMessage;
  linkedTrace: TraceSummary | null;
  onInspect: (traceId: string) => void;
}) {
  const role = String(message.role || 'assistant').toLowerCase();
  const content = message.content ?? '';
  const contentText = content || (typeof message.tool_calls === 'string' ? message.tool_calls : message.tool_calls ? JSON.stringify(message.tool_calls) : '');
  const isUser = role === 'user';
  const isTool = role === 'tool';
  const isSystem = role === 'system';
  return (
    <div
      className={cn(
        'rounded-xl border p-3',
        isUser ? 'border-accent/20 bg-accent-soft/50' : role === 'assistant' ? 'border-line bg-surface-2' : 'border-line bg-surface',
      )}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-fg-3">{role || 'message'}</span>
        {message.name && <span className="text-[10.5px] text-fg-3">{message.name}</span>}
        {message.created_at ? <span className="text-[10.5px] text-fg-3">{formatDateTime(message.created_at)}</span> : null}
        {linkedTrace && (
          <button
            type="button"
            onClick={() => onInspect(linkedTrace.trace_id)}
            className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
          >
            Inspect trace <ArrowUpRight className="h-3 w-3" />
          </button>
        )}
      </div>
      {contentText &&
        (isTool || isSystem ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-fg-2">{contentText}</pre>
        ) : (
          <Markdown>{contentText}</Markdown>
        ))}
      {message.tool_calls != null && content && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] font-medium text-fg-3 hover:text-fg">Tool calls</summary>
          <JsonView className="mt-1.5" value={message.tool_calls} maxHeight="220px" />
        </details>
      )}
    </div>
  );
}

export function ThreadsView({
  onInspect,
  traceRefreshKey,
}: {
  onInspect: (traceId: string) => void;
  traceRefreshKey?: number;
}) {
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useQueryState<string>('thread', '');
  const [search, setSearch] = useState('');

  const sessionsQuery = useQuery({
    queryKey: ['sessions'],
    queryFn: api.sessions.list,
  });

  const sessions = useMemo(() => sessionsQuery.data ?? [], [sessionsQuery.data]);
  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase();
    if (!text) return sessions;
    return sessions.filter((session) => `${session.session_id} ${session.title ?? ''}`.toLowerCase().includes(text));
  }, [sessions, search]);

  const detailQuery = useQuery({
    queryKey: ['session', selectedId],
    queryFn: () => api.sessions.get(selectedId),
    enabled: Boolean(selectedId),
  });
  const detail = detailQuery.data;
  const traces = detail?.traces ?? [];
  const messages = detail?.messages ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(270px,340px)_minmax(0,1fr)]">
      <Card className="flex min-w-0 flex-col p-3">
        <SectionHeader
          title="Threads"
          description="Multi-turn conversations from recorded sessions."
          actions={<Badge tone="neutral">{sessions.length}</Badge>}
        />
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search threads by id or title"
            aria-label="Search threads"
            className="pl-8"
          />
        </div>
        <div className="mt-2 lg:max-h-[calc(100vh-300px)] lg:overflow-y-auto">
          {sessionsQuery.isLoading ? (
            <div className="flex justify-center py-10">
              <Spinner label="Loading threads…" />
            </div>
          ) : sessionsQuery.isError ? (
            <EmptyState
              compact
              icon={<RefreshCw className="h-4 w-4" />}
              title="Could not load threads"
              description={sessionsQuery.error instanceof Error ? sessionsQuery.error.message : undefined}
              action={
                <Button size="sm" variant="secondary" onClick={() => void sessionsQuery.refetch()}>
                  Retry
                </Button>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              compact
              icon={<MessageSquare className="h-4 w-4" />}
              title={sessions.length ? 'No threads match' : 'No threads yet'}
              description={
                sessions.length
                  ? 'Try another search term.'
                  : 'Threads appear after chat runs are recorded with a session id.'
              }
            />
          ) : (
            <div className="space-y-1">
              {filtered.map((session) => {
                const active = session.session_id === selectedId;
                return (
                  <button
                    key={session.session_id}
                    type="button"
                    onClick={() => setSelectedId(session.session_id)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      active
                        ? 'border-accent/30 bg-accent-soft text-fg'
                        : 'border-transparent text-fg-2 hover:border-line hover:bg-surface-2',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        active ? 'bg-accent/15 text-accent' : 'bg-surface-3 text-fg-3',
                      )}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[11.5px] font-medium text-fg">
                        {session.title || session.session_id}
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-fg-3">
                        {session.message_count ?? 0} messages · {timeAgo(session.updated_at)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <Card className="min-w-0 p-0">
        {!selectedId ? (
          <div className="p-5">
            <EmptyState
              icon={<MessageSquare className="h-4 w-4" />}
              title="Select a thread"
              description="Pick a conversation on the left to read the full transcript and inspect the traces recorded for each turn."
            />
          </div>
        ) : detailQuery.isLoading ? (
          <div className="flex justify-center py-20">
            <Spinner label="Loading thread…" />
          </div>
        ) : detailQuery.isError ? (
          <div className="p-5">
            <EmptyState
              icon={<RefreshCw className="h-4 w-4" />}
              title="Could not load thread"
              description={detailQuery.error instanceof Error ? detailQuery.error.message : undefined}
              action={
                <Button size="sm" variant="secondary" onClick={() => void detailQuery.refetch()}>
                  Retry
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
              <div className="min-w-0">
                <p className="eyebrow mb-1">Thread</p>
                <h2 className="break-all font-mono text-[13.5px] font-semibold text-fg">{selectedId}</h2>
                <p className="mt-1 text-[11.5px] text-fg-3">
                  {messages.length} messages · {traces.length} linked trace{traces.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate({ to: '/sessions', search: { session: selectedId } } as never)}
                >
                  Open in Sessions
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => navigate({ to: '/playground', search: { session: selectedId } } as never)}
                >
                  Resume in Playground <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="space-y-3 p-4">
              {messages.length === 0 ? (
                <EmptyState compact title="No messages in this thread" description="The session has no stored messages." />
              ) : (
                messages.map((message, index) => (
                  <ThreadMessage
                    key={index}
                    message={message}
                    linkedTrace={traceForMessage(message, traces)}
                    onInspect={onInspect}
                  />
                ))
              )}
              {traces.length > 0 && (
                <div className="border-t border-line pt-3">
                  <p className="eyebrow mb-2">Linked traces</p>
                  <div className="space-y-1">
                    {traces.map((trace) => (
                      <button
                        key={trace.trace_id}
                        type="button"
                        onClick={() => onInspect(trace.trace_id)}
                        className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left transition-colors hover:border-line hover:bg-surface-2"
                      >
                        <Activity className="h-3.5 w-3.5 shrink-0 text-fg-3" />
                        <span className="truncate text-xs font-medium text-fg">{trace.agent_name || 'Agent run'}</span>
                        <span className="truncate text-[11px] text-fg-3">
                          {trace.input_prompt ? `· ${trace.input_prompt.slice(0, 60)}` : ''}
                        </span>
                        <span className="ml-auto flex shrink-0 items-center gap-2">
                          <StatusBadge status={trace.status} />
                          <span className="text-[10.5px] text-fg-3">{timeAgo(trace.start_time)}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-fg-3" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <span className="sr-only" key={traceRefreshKey}>
                refreshed
              </span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
