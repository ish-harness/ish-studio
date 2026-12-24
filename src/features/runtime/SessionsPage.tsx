import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  ExternalLink,
  GitBranch,
  History,
  MessagesSquare,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { ChatMessage, SessionSummary, TraceSummary } from '../../api/types';
import { toast } from '../../app/store';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, SectionHeader } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { JsonView } from '../../components/ui/JsonView';
import { Markdown } from '../../components/ui/Markdown';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, timeAgo, truncate } from '../../lib/format';
import { useQueryState } from '../../lib/useQueryState';
import { LoadingBlock, QueryError, errorMessage } from './shared';

/** Match a user message to its recorded trace by prompt text and nearest time. */
function traceForMessage(message: ChatMessage, traces: TraceSummary[]): TraceSummary | null {
  if (!message.content) return null;
  const candidates = traces.filter((trace) => trace.input_prompt === message.content);
  if (!candidates.length) return null;
  const at = message.created_at ?? 0;
  return candidates.reduce((best, item) =>
    Math.abs((item.start_time ?? 0) - at) < Math.abs((best.start_time ?? 0) - at) ? item : best,
  );
}

function roleTone(role: string): 'accent' | 'violet' | 'warn' | 'neutral' | 'ok' {
  if (role === 'user') return 'accent';
  if (role === 'system') return 'violet';
  if (role === 'tool') return 'warn';
  if (role === 'assistant') return 'ok';
  return 'neutral';
}

function MessageBubble({
  message,
  traces,
  onInspect,
}: {
  message: ChatMessage;
  traces: TraceSummary[];
  onInspect: (traceId: string) => void;
}) {
  const role = String(message.role || 'assistant').toLowerCase();
  const content = message.content ?? '';
  const toolCalls = message.tool_calls;
  const hasToolCalls =
    toolCalls != null && (typeof toolCalls !== 'string' || toolCalls.trim().length > 0) && !(Array.isArray(toolCalls) && toolCalls.length === 0);
  const linked = role === 'user' ? traceForMessage(message, traces) : null;

  return (
    <div
      className={cn(
        'rounded-xl border px-3.5 py-3',
        role === 'user' ? 'border-accent/25 bg-accent-soft/50' : 'border-line bg-surface-2/60',
      )}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <Badge tone={roleTone(role)}>{role}</Badge>
        {message.name && <span className="text-[11px] text-fg-3">{message.name}</span>}
        {message.tool_call_id && <span className="font-mono text-[10.5px] text-fg-3">call {message.tool_call_id}</span>}
        {message.created_at ? <span className="text-[11px] text-fg-3">{formatDateTime(message.created_at)}</span> : null}
        {linked && (
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => onInspect(linked.trace_id)}>
            Inspect trace <ExternalLink className="h-3 w-3" />
          </Button>
        )}
      </div>
      {content ? (
        role === 'assistant' ? (
          <Markdown>{content}</Markdown>
        ) : (
          <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-fg-2">{content}</pre>
        )
      ) : null}
      {hasToolCalls && (
        <div className="mt-2">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Tool calls</p>
          <JsonView value={toolCalls} maxHeight="240px" />
        </div>
      )}
    </div>
  );
}

function SessionListItem({
  session,
  active,
  onSelect,
}: {
  session: SessionSummary;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        active ? 'border-accent/40 bg-accent-soft/60' : 'border-transparent hover:border-line hover:bg-surface-2',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
          active ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg-3',
        )}
      >
        <MessagesSquare className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[11.5px] font-medium text-fg">
            {session.title || truncate(session.session_id, 28)}
          </span>
          <span className="shrink-0 text-[10.5px] text-fg-3">{timeAgo(session.updated_at ?? session.created_at)}</span>
        </span>
        <span className="mt-0.5 block text-[11px] text-fg-3">
          {session.message_count ?? 0} messages
          {session.title ? <span className="ml-1 font-mono">· {truncate(session.session_id, 16)}</span> : null}
        </span>
      </span>
    </button>
  );
}

export function SessionsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sessionParam, setSessionParam] = useQueryState<string>('session', '');
  const [search, setSearch] = useState('');
  const [forking, setForking] = useState(false);

  const sessionsQuery = useQuery({ queryKey: ['sessions'], queryFn: api.sessions.list });
  const sessions = useMemo(
    () =>
      [...(sessionsQuery.data ?? [])].sort(
        (a, b) => (b.updated_at ?? b.created_at ?? 0) - (a.updated_at ?? a.created_at ?? 0),
      ),
    [sessionsQuery.data],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((session) =>
      `${session.session_id} ${session.title ?? ''}`.toLowerCase().includes(q),
    );
  }, [sessions, search]);

  const activeId = sessionParam || filtered[0]?.session_id || '';
  const detailQuery = useQuery({
    queryKey: ['session', activeId],
    queryFn: () => api.sessions.get(activeId),
    enabled: Boolean(activeId),
  });

  const detail = detailQuery.data;
  const messages = detail?.messages ?? [];
  const traces = detail?.traces ?? [];

  const inspectTrace = (traceId: string) => {
    navigate({ to: '/traces', search: { trace: traceId } } as never);
  };

  const resume = () => {
    if (!activeId) return;
    navigate({ to: '/playground', search: { session: activeId } } as never);
  };

  const fork = async () => {
    if (!activeId || forking) return;
    setForking(true);
    try {
      const result = await api.sessions.fork(activeId);
      const newId = result.session_id;
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      if (newId) {
        setSessionParam(newId);
        toast('Conversation forked', { description: `New session ${newId}`, tone: 'success' });
      } else {
        toast('Conversation forked', { tone: 'success' });
      }
    } catch (error) {
      toast('Could not fork conversation', { description: errorMessage(error), tone: 'error' });
    } finally {
      setForking(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Sessions"
        description="Review conversation threads, open the traces behind each turn, fork a thread, or resume it in the Playground."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void sessionsQuery.refetch()} disabled={sessionsQuery.isFetching}>
            <RefreshCw className={cn('h-3.5 w-3.5', sessionsQuery.isFetching && 'animate-spin')} /> Refresh
          </Button>
        }
      />

      {sessionsQuery.isError ? (
        <QueryError message={`Could not load sessions: ${errorMessage(sessionsQuery.error)}`} onRetry={() => void sessionsQuery.refetch()} />
      ) : sessionsQuery.isPending ? (
        <LoadingBlock label="Loading sessions…" />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<History className="h-4.5 w-4.5" />}
          title="No conversations yet"
          description="Sessions appear here after your first chat or streaming run in the Playground."
          action={
            <Button variant="primary" size="sm" onClick={() => navigate({ to: '/playground' } as never)}>
              <Send className="h-3.5 w-3.5" /> Open Playground
            </Button>
          }
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(250px,30%)_minmax(0,1fr)]">
          <Card className="p-3">
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search sessions"
                aria-label="Search sessions"
                className="pl-8"
              />
            </div>
            <p className="px-1 pb-1.5 text-[11px] text-fg-3">
              {filtered.length} of {sessions.length} conversations
            </p>
            <div className="flex max-h-[calc(100vh-300px)] min-h-[180px] flex-col gap-1 overflow-y-auto pr-0.5">
              {filtered.map((session) => (
                <SessionListItem
                  key={session.session_id}
                  session={session}
                  active={session.session_id === activeId}
                  onSelect={() => setSessionParam(session.session_id)}
                />
              ))}
              {filtered.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-fg-3">No sessions match “{search}”.</p>
              )}
            </div>
          </Card>

          <div className="min-w-0">
            {!activeId ? (
              <EmptyState
                icon={<History className="h-4.5 w-4.5" />}
                title="Select a conversation"
                description="Choose a session on the left to read its transcript and linked traces."
              />
            ) : detailQuery.isError ? (
              <QueryError
                message={`Could not load session ${activeId}: ${errorMessage(detailQuery.error)}`}
                onRetry={() => void detailQuery.refetch()}
              />
            ) : detailQuery.isPending ? (
              <LoadingBlock label="Loading transcript…" />
            ) : (
              <Card className="overflow-hidden">
                <div className="border-b border-line p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="eyebrow mb-1">Session</p>
                      <h2 className="break-all font-mono text-[14px] font-semibold text-fg">{activeId}</h2>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-3">
                        <span>{messages.length} messages</span>
                        {traces.length > 0 && <span>{traces.length} linked traces</span>}
                        {sessions.find((session) => session.session_id === activeId)?.updated_at ? (
                          <span>Updated {formatDateTime(sessions.find((session) => session.session_id === activeId)?.updated_at)}</span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => void fork()} disabled={forking}>
                        <GitBranch className="h-3.5 w-3.5" /> {forking ? 'Forking…' : 'Fork conversation'}
                      </Button>
                      <Button variant="primary" size="sm" onClick={resume}>
                        <Send className="h-3.5 w-3.5" /> Resume chat
                      </Button>
                    </div>
                  </div>

                  {traces.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                      <span className="mr-1 text-[11px] font-medium text-fg-3">Linked traces</span>
                      {traces.map((trace) => (
                        <button
                          key={trace.trace_id}
                          type="button"
                          onClick={() => inspectTrace(trace.trace_id)}
                          title={`Inspect trace ${trace.trace_id}`}
                          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[10.5px] text-fg-2 transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', /fail|error/i.test(trace.status ?? '') ? 'bg-bad' : 'bg-ok')} />
                          {trace.trace_id.slice(0, 12)}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <SectionHeader
                  className="px-4 pt-4"
                  title="Transcript"
                  description="Assistant turns render as markdown; tool calls stay collapsed."
                  actions={traces.length > 0 ? <Badge tone="neutral">{traces.length} traces</Badge> : undefined}
                />

                <div className="flex flex-col gap-3 p-4">
                  {messages.map((message, index) => (
                    <MessageBubble
                      key={`${index}-${message.role}`}
                      message={message}
                      traces={traces}
                      onInspect={inspectTrace}
                    />
                  ))}
                  {messages.length === 0 && (
                    <EmptyState
                      compact
                      title="No messages recorded"
                      description="This session exists, but no message transcript was returned by the server."
                    />
                  )}
                </div>

                {traces.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-line bg-surface-2/40 px-4 py-3">
                    {traces.slice(0, 6).map((trace) => (
                      <button
                        key={trace.trace_id}
                        type="button"
                        onClick={() => inspectTrace(trace.trace_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] text-fg-2 transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        <StatusBadge status={trace.status} />
                        <span className="max-w-[220px] truncate">{truncate(trace.input_prompt || trace.trace_id, 42)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
