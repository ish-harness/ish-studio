import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ExternalLink, Play, RotateCcw, Settings, Sparkles, Square, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import { useRepoList } from '../../api/studio/hooks';
import { promptsRepo } from '../../api/studio/repos';
import type { ChatRequest } from '../../api/types';
import type { Prompt } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Switch } from '../../components/ui/Checkbox';
import { CopyButton } from '../../components/ui/CopyButton';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { Markdown } from '../../components/ui/Markdown';
import { Spinner } from '../../components/ui/Spinner';
import { prettyJson, truncate } from '../../lib/format';
import { uid } from '../../lib/id';
import { promptVariables } from '../../lib/prompts';
import { renderTemplate, sampleValues } from '../../lib/template';

const PROVIDERS = [
  { value: 'mock', label: 'Local mock' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'custom', label: 'OpenAI-compatible' },
];

const SUGGESTIONS = [
  'Summarize the latest support traces in this workspace.',
  'Draft a reply to a customer whose order arrived damaged.',
  'List the failed runs from today and suggest a fix.',
];

interface RunEvent {
  type: string;
  data: unknown;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  events?: RunEvent[];
  error?: boolean;
}

interface Banner {
  kind: 'trace' | 'session' | 'prompt';
  id: string;
  note: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Pull streamed token text out of a token event payload. */
function tokenText(data: unknown): string {
  if (typeof data === 'string') return data;
  const obj = asRecord(data);
  const inner = obj.data && typeof obj.data === 'object' ? asRecord(obj.data) : undefined;
  if (inner) {
    const candidate = inner.text ?? inner.delta ?? inner.token ?? inner.content;
    if (typeof candidate === 'string') return candidate;
  }
  const direct = obj.text ?? obj.delta ?? obj.token ?? (typeof obj.data === 'string' ? obj.data : undefined);
  return typeof direct === 'string' ? direct : '';
}

export interface ChatPanelProps {
  promptParam: string;
  traceParam: string;
  sessionParam: string;
  skillParam: string;
  clearPromptParam: () => void;
  clearTraceParam: () => void;
  clearSessionParam: () => void;
  clearSkillParam: () => void;
}

export function ChatPanel({
  promptParam,
  traceParam,
  sessionParam,
  skillParam,
  clearPromptParam,
  clearTraceParam,
  clearSessionParam,
  clearSkillParam,
}: ChatPanelProps) {
  const navigate = useNavigate();
  const { items: prompts } = useRepoList(promptsRepo);
  const skillsQuery = useQuery({ queryKey: ['skills'], queryFn: api.skills.list, staleTime: 30000 });

  const [provider, setProvider] = useState('mock');
  const [model, setModel] = useState('');
  const [temperature, setTemperature] = useState('0.2');
  const [maxTurns, setMaxTurns] = useState('4');
  const [maxTokens, setMaxTokens] = useState('');
  const [maxCost, setMaxCost] = useState('');
  const [requestKey, setRequestKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [skillId, setSkillId] = useState(skillParam || '');
  const [workspaceTools, setWorkspaceTools] = useState(false);
  const [attachBlackboard, setAttachBlackboard] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [promptId, setPromptId] = useState(promptParam || '');
  const [message, setMessage] = useState('');
  const [conversation, setConversation] = useState<ChatEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const handledRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  const skills = skillsQuery.data ?? [];

  const applyPrompt = useCallback(
    (prompt: Prompt, announce = true) => {
      const variables = promptVariables(prompt);
      const values = sampleValues(variables);
      const messages = prompt.messages ?? [];
      const system =
        prompt.type === 'chat'
          ? messages
              .filter((item) => item.role === 'system')
              .map((item) => renderTemplate(item.content ?? '', values))
              .join('\n\n')
          : '';
      const userParts =
        prompt.type === 'chat'
          ? messages
              .filter((item) => item.role !== 'system' && item.role !== 'placeholder')
              .map((item) => renderTemplate(item.content ?? '', values))
              .filter(Boolean)
          : [renderTemplate(prompt.template ?? '', values)];
      setSystemPrompt(system);
      setMessage(userParts.join('\n\n'));
      setPromptId(prompt.id);
      if (announce) {
        toast('Prompt applied', { description: `${prompt.name} was rendered with sample values. Edit before running.` });
      }
    },
    [],
  );

  /* Load context from URL params once. */
  useEffect(() => {
    if (!traceParam) return;
    const marker = `trace:${traceParam}`;
    if (handledRef.current.has(marker)) return;
    handledRef.current.add(marker);
    let active = true;
    (async () => {
      try {
        const trace = await api.traces.get(traceParam);
        if (!active) return;
        setMessage(trace.input_prompt ?? '');
        const turns = (trace.session_messages ?? []).filter((item) => item.role === 'user' || item.role === 'assistant');
        const system = (trace.session_messages ?? [])
          .filter((item) => item.role === 'system')
          .map((item) => item.content ?? '')
          .join('\n\n');
        if (system) setSystemPrompt(system);
        if (turns.length) {
          setConversation(
            turns.map((item) => ({
              id: uid('msg'),
              role: item.role === 'user' ? 'user' : 'assistant',
              content: item.content ?? '',
            })),
          );
        }
        setBanner({
          kind: 'trace',
          id: traceParam,
          note: 'Message and messages were loaded from the recorded trace. Edit them before running.',
        });
        clearTraceParam();
      } catch (err) {
        if (active) toast('Could not load trace', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traceParam]);

  useEffect(() => {
    if (!sessionParam) return;
    const marker = `session:${sessionParam}`;
    if (handledRef.current.has(marker)) return;
    handledRef.current.add(marker);
    let active = true;
    (async () => {
      try {
        const session = await api.sessions.get(sessionParam);
        if (!active) return;
        setSessionId(sessionParam);
        const messages = session.messages ?? [];
        const system = messages
          .filter((item) => item.role === 'system')
          .map((item) => item.content ?? '')
          .join('\n\n');
        if (system) setSystemPrompt(system);
        const turns = messages.filter((item) => item.role === 'user' || item.role === 'assistant');
        setConversation(
          turns.map((item) => ({
            id: uid('msg'),
            role: item.role === 'user' ? 'user' : 'assistant',
            content: item.content ?? '',
          })),
        );
        setBanner({ kind: 'session', id: sessionParam, note: 'Continue the conversation; new turns are appended to this session.' });
        clearSessionParam();
      } catch (err) {
        if (active) toast('Could not load session', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionParam]);

  useEffect(() => {
    if (!promptParam) return;
    const prompt = prompts.find((item) => item.id === promptParam);
    if (!prompt) return;
    const marker = `prompt:${promptParam}`;
    if (handledRef.current.has(marker)) return;
    handledRef.current.add(marker);
    applyPrompt(prompt, false);
    setBanner({ kind: 'prompt', id: prompt.name, note: 'The composer and system prompt were filled from this prompt with sample values.' });
    clearPromptParam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptParam, prompts]);

  useEffect(() => {
    if (!skillParam) return;
    const marker = `skill:${skillParam}`;
    if (handledRef.current.has(marker)) return;
    handledRef.current.add(marker);
    setSkillId(skillParam);
    clearSkillParam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillParam]);

  // Once a consumed URL param is cleared, allow the same link to work again later.
  useEffect(() => {
    const prefixes: string[] = [];
    if (!promptParam) prefixes.push('prompt:');
    if (!traceParam) prefixes.push('trace:');
    if (!sessionParam) prefixes.push('session:');
    if (!skillParam) prefixes.push('skill:');
    if (!prefixes.length) return;
    for (const marker of [...handledRef.current]) {
      if (prefixes.some((prefix) => marker.startsWith(prefix))) handledRef.current.delete(marker);
    }
  }, [promptParam, traceParam, sessionParam, skillParam]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [conversation, busy]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const latestAssistantId = useMemo(() => {
    for (let index = conversation.length - 1; index >= 0; index--) {
      if (conversation[index].role === 'assistant') return conversation[index].id;
    }
    return null;
  }, [conversation]);

  const run = async () => {
    const text = message.trim();
    if (!text || busy) return;
    const assistantId = uid('msg');
    const userId = uid('msg');
    setConversation((prev) => [
      ...prev,
      { id: userId, role: 'user', content: text },
      { id: assistantId, role: 'assistant', content: '', events: [] },
    ]);
    setMessage('');
    setTraceId(null);
    setBusy(true);
    setStreamingId(assistantId);
    const controller = new AbortController();
    abortRef.current = controller;

    const updateAssistant = (updater: (entry: ChatEntry) => ChatEntry) => {
      setConversation((prev) => prev.map((entry) => (entry.id === assistantId ? updater(entry) : entry)));
    };
    const appendDelta = (delta: string) => {
      if (!delta) return;
      updateAssistant((entry) => ({ ...entry, content: entry.content + delta }));
    };

    const body: ChatRequest = {
      message: text,
      system_prompt: systemPrompt.trim() || undefined,
      provider,
      model: model.trim() || undefined,
      api_key: requestKey.trim() || undefined,
      base_url: baseUrl.trim() || undefined,
      skill_id: skillId || undefined,
      workspace_tools: workspaceTools,
      attach_blackboard: attachBlackboard,
      temperature: Number.isFinite(Number(temperature)) && temperature !== '' ? Number(temperature) : 0.2,
      max_turns: Number.isFinite(Number(maxTurns)) && maxTurns !== '' ? Number(maxTurns) : 4,
      max_tokens: Number(maxTokens) > 0 ? Number(maxTokens) : undefined,
      max_cost_usd: Number(maxCost) > 0 ? Number(maxCost) : undefined,
      session_id: sessionId.trim() || undefined,
    };

    let aborted = false;
    try {
      for await (const event of api.chatStream(body, controller.signal)) {
        const raw = asRecord(event.data);
        const inner = raw.data && typeof raw.data === 'object' ? asRecord(raw.data) : undefined;
        const type = String(raw.event_type ?? event.event ?? 'event');

        if (type === 'token' || event.event === 'token') {
          appendDelta(tokenText(event.data));
        } else if (event.event === 'done' || type === 'done') {
          const finalContent = typeof inner?.content === 'string' ? inner.content : typeof raw.content === 'string' ? raw.content : undefined;
          if (finalContent) updateAssistant((entry) => ({ ...entry, content: finalContent }));
          const nextSession = inner?.session_id ?? raw.session_id;
          if (nextSession != null && String(nextSession)) setSessionId(String(nextSession));
          const nextTrace = inner?.trace_id ?? raw.trace_id;
          if (nextTrace != null && String(nextTrace)) {
            setTraceId(String(nextTrace));
            toast('Run recorded', { description: `Trace ${String(nextTrace).slice(0, 12)}`, tone: 'success' });
          }
        } else if (event.event === 'error' || type === 'error') {
          const errorMessage = raw.error ?? inner?.error ?? raw.message ?? inner?.message ?? 'Agent run failed';
          throw new Error(typeof errorMessage === 'string' ? errorMessage : JSON.stringify(errorMessage));
        } else {
          updateAssistant((entry) => ({
            ...entry,
            events: [...(entry.events ?? []), { type: String(event.event ?? type), data: inner ?? raw }],
          }));
        }
      }
      if (!controller.signal.aborted) {
        setConversation((prev) =>
          prev.map((entry) =>
            entry.id === assistantId && !entry.content
              ? { ...entry, content: '*(No output text was returned by the server.)*' }
              : entry,
          ),
        );
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) {
        aborted = true;
      } else {
        const reason = err instanceof Error ? err.message : String(err);
        updateAssistant((entry) => ({
          ...entry,
          error: true,
          content: `${entry.content ? `${entry.content}\n\n` : ''}Run failed: ${reason}`,
        }));
        toast('Run failed', { description: reason, tone: 'error' });
      }
    } finally {
      if (aborted) {
        updateAssistant((entry) => ({
          ...entry,
          content: `${entry.content}${entry.content ? '\n\n' : ''}*Stopped.*`,
        }));
      }
      abortRef.current = null;
      setBusy(false);
      setStreamingId(null);
    }
  };

  const startNewSession = () => {
    if (busy) abortRef.current?.abort();
    setSessionId('');
    setConversation([]);
    setTraceId(null);
    setBanner(null);
    setMessage('');
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-3">
        {banner && (
          <Card className="flex flex-wrap items-center gap-2 border-info/30 bg-info-soft/60 px-3 py-2 text-xs text-info">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">
              {banner.kind === 'trace' ? 'Loaded trace ' : banner.kind === 'session' ? 'Resumed session ' : 'Loaded prompt '}
              <code className="font-mono">{truncate(banner.id, 28)}</code> — {banner.note}
            </span>
            {banner.kind === 'trace' && (
              <Button size="xs" variant="ghost" onClick={() => navigate({ to: '/traces', search: { trace: banner.id } } as never)}>
                Inspect trace <ExternalLink className="h-3 w-3" />
              </Button>
            )}
            <Button size="icon-sm" variant="ghost" aria-label="Dismiss banner" onClick={() => setBanner(null)}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </Card>
        )}

        <Card className="flex min-h-[520px] min-w-0 flex-1 flex-col overflow-hidden">
          <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
            {conversation.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="h-4 w-4" />}
                title="What should the agent do?"
                description="Send a message below. Tokens stream in live as the run is recorded by ish-server."
                action={
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setMessage(suggestion)}
                        className="max-w-full rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-fg-2 transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-fg"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                }
                className="border-0 bg-transparent py-8"
              />
            ) : (
              conversation.map((entry) =>
                entry.role === 'user' ? (
                  <div key={entry.id} className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-md bg-accent-soft px-3.5 py-2.5">
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-accent">You</p>
                      <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-fg">{entry.content}</p>
                    </div>
                  </div>
                ) : (
                  <div key={entry.id} className="flex min-w-0 gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-fg-3">ISH Agent</p>
                      {entry.content ? (
                        <Markdown className={entry.error ? 'text-bad' : undefined}>{entry.content}</Markdown>
                      ) : busy && streamingId === entry.id ? (
                        <Spinner label="Thinking…" />
                      ) : null}
                      {entry.events && entry.events.length > 0 && (
                        <details className="mt-2 rounded-lg border border-line bg-surface-2/60" open={busy && entry.id === latestAssistantId && !entry.content}>
                          <summary className="cursor-pointer px-2.5 py-1.5 text-[11px] font-medium text-fg-3">
                            Run events ({entry.events.length})
                          </summary>
                          <div className="space-y-2 px-2.5 pb-2.5">
                            {entry.events.map((event, index) => (
                              <div key={index} className="min-w-0">
                                <Badge tone="violet">{event.type}</Badge>
                                <pre className="mt-1 max-h-36 overflow-auto rounded-md border border-line bg-surface p-2 font-mono text-[10.5px] leading-relaxed text-fg-2">
                                  {prettyJson(event.data)}
                                </pre>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  </div>
                ),
              )
            )}
          </div>

          {traceId && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-2/50 px-3 py-2 text-[11px] text-fg-3">
              <span>
                Trace recorded · <code className="font-mono text-fg-2">{traceId}</code>
              </span>
              <span className="flex-1" />
              <CopyButton text={traceId} iconOnly label="Copy trace id" />
              <Button size="xs" variant="secondary" onClick={() => navigate({ to: '/traces', search: { trace: traceId } } as never)}>
                Inspect trace <ExternalLink className="h-3 w-3" />
              </Button>
            </div>
          )}

          <div className="border-t border-line p-3">
            <Textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={3}
              placeholder="Ask anything, or describe the task you want the agent to handle…"
              aria-label="Message your agent"
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void run();
                }
              }}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="hidden text-[11px] text-fg-3 sm:inline">⌘/Ctrl + Enter to run</span>
              <span className="flex-1" />
              {busy ? (
                <Button variant="secondary" onClick={stop}>
                  <Square className="h-3.5 w-3.5" /> Stop
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setConversation([]);
                    setTraceId(null);
                  }}
                  disabled={conversation.length === 0}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear chat
                </Button>
              )}
              <Button variant="primary" onClick={() => void run()} disabled={busy || !message.trim()}>
                <Play className="h-3.5 w-3.5" /> {busy ? 'Running…' : 'Run agent'}
              </Button>
            </div>
          </div>
        </Card>

        <p className="px-1 text-[11px] leading-relaxed text-fg-3">
          Chat turns call <code className="font-mono text-fg-2">POST /api/chat/stream</code>. Tool events, token usage, and the final trace are stored in ish-server.
        </p>
      </div>

      <aside className="min-w-0 space-y-3">
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
              <Settings className="h-3.5 w-3.5 text-fg-3" /> Run settings
            </h2>
            <Button variant="ghost" size="xs" onClick={startNewSession}>
              <RotateCcw className="h-3 w-3" /> New session
            </Button>
          </div>

          <div className="mt-3 space-y-3">
            <Field label="Apply prompt" htmlFor="chat-prompt" hint="Fills the system prompt and composer with sample values.">
              <Select
                id="chat-prompt"
                value={promptId}
                onChange={(event) => {
                  const nextId = event.target.value;
                  setPromptId(nextId);
                  const prompt = prompts.find((item) => item.id === nextId);
                  if (prompt) applyPrompt(prompt, true);
                }}
                className="w-full"
              >
                <option value="">No prompt selected</option>
                {prompts.map((prompt) => (
                  <option key={prompt.id} value={prompt.id}>
                    {prompt.name}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Provider" htmlFor="chat-provider">
                <Select id="chat-provider" value={provider} onChange={(event) => setProvider(event.target.value)} className="w-full">
                  {PROVIDERS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Model" htmlFor="chat-model">
                <Input id="chat-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder="Provider default" />
              </Field>
            </div>

            <Field label="Skill" htmlFor="chat-skill">
              <Select id="chat-skill" value={skillId} onChange={(event) => setSkillId(event.target.value)} className="w-full">
                <option value="">No skill selected</option>
                {skills.map((skill) => (
                  <option key={skill.id} value={skill.id}>
                    {skill.name}
                  </option>
                ))}
                {skillId && !skills.some((skill) => skill.id === skillId) && <option value={skillId}>{skillId}</option>}
              </Select>
            </Field>
            {skillsQuery.isError && <p className="text-[11px] text-fg-3">Skills could not be loaded from ish-server.</p>}

            <div className="space-y-2.5 rounded-lg border border-line bg-surface-2/60 p-3">
              <label className="flex items-center justify-between gap-3 text-xs text-fg-2">
                <span>Workspace read tools</span>
                <Switch checked={workspaceTools} onCheckedChange={setWorkspaceTools} aria-label="Enable workspace read tools" />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-fg-2">
                <span>Attach Blackboard values</span>
                <Switch checked={attachBlackboard} onCheckedChange={setAttachBlackboard} aria-label="Attach Blackboard values" />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Temperature" htmlFor="chat-temperature">
                <Input id="chat-temperature" type="number" min={0} max={2} step={0.1} value={temperature} onChange={(event) => setTemperature(event.target.value)} />
              </Field>
              <Field label="Max turns" htmlFor="chat-max-turns">
                <Input id="chat-max-turns" type="number" min={1} max={32} value={maxTurns} onChange={(event) => setMaxTurns(event.target.value)} />
              </Field>
              <Field label="Token budget" htmlFor="chat-max-tokens">
                <Input id="chat-max-tokens" type="number" min={0} value={maxTokens} onChange={(event) => setMaxTokens(event.target.value)} placeholder="No limit" />
              </Field>
              <Field label="Cost budget (USD)" htmlFor="chat-max-cost">
                <Input id="chat-max-cost" type="number" min={0} step={0.01} value={maxCost} onChange={(event) => setMaxCost(event.target.value)} placeholder="No limit" />
              </Field>
            </div>

            <Field label="System prompt" htmlFor="chat-system">
              <Textarea
                id="chat-system"
                rows={3}
                value={systemPrompt}
                onChange={(event) => setSystemPrompt(event.target.value)}
                placeholder="Optional instructions for this run"
              />
            </Field>

            <Field label="Session ID" htmlFor="chat-session" hint="Leave blank to start a new conversation, or keep the value to continue a thread.">
              <Input id="chat-session" value={sessionId} onChange={(event) => setSessionId(event.target.value)} placeholder="Auto-generated" />
            </Field>

            <details className="rounded-lg border border-line bg-surface-2/50 p-3">
              <summary className="cursor-pointer text-xs font-medium text-fg-2">Provider credentials</summary>
              <div className="mt-2.5 space-y-3">
                <Field label="Request API key" htmlFor="chat-key" hint="Sent with this request only; never stored.">
                  <Input
                    id="chat-key"
                    type="password"
                    autoComplete="off"
                    value={requestKey}
                    onChange={(event) => setRequestKey(event.target.value)}
                    placeholder="Optional"
                  />
                </Field>
                <Field label="OpenAI-compatible base URL" htmlFor="chat-base">
                  <Input id="chat-base" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="Optional custom endpoint" />
                </Field>
              </div>
            </details>
          </div>
        </Card>
      </aside>
    </div>
  );
}
