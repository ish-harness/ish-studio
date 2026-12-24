import type {
  AnalyticsResponse,
  ApiKeyRecord,
  ApprovalRequest,
  AuditEntry,
  BlackboardEntry,
  CheckpointItem,
  ChatDone,
  ChatRequest,
  DecideRequest,
  EvaluationRunDetail,
  EvaluationsListResponse,
  EvaluationsResponse,
  EvaluationsListResponse as _EvalList,
  IssuedKeyResponse,
  MaskPattern,
  MaskTestResponse,
  Score,
  SessionDetail,
  SessionSummary,
  SideEffectIntent,
  Skill,
  SkillRevision,
  StatusResponse,
  TenantQuota,
  TraceDetail,
  TraceListQuery,
  TraceListResponse,
  WorkflowDetail,
  WorkflowStep,
} from './types';

export const API_BASE = (import.meta.env.VITE_ISH_SERVER_URL || '').replace(/\/$/, '');

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export type QueryValue = string | number | boolean | null | undefined;

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export function getApiKey(): string {
  try {
    return sessionStorage.getItem('ish.apiKey') ?? '';
  } catch {
    return '';
  }
}

export function setStoredApiKey(key: string): void {
  try {
    sessionStorage.setItem('ish.apiKey', key);
  } catch {
    // storage may be unavailable in private mode
  }
}

export function clearStoredApiKey(): void {
  try {
    sessionStorage.removeItem('ish.apiKey');
  } catch {
    // ignore
  }
}

export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const key = getApiKey();
  return { ...(key ? { 'X-Ish-Key': key } : {}), ...(extra ?? {}) };
}

export function buildQuery(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

interface FetchOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Skip JSON content-type (for text or raw bodies). */
  rawBody?: BodyInit;
}

export async function ishFetch<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { method = 'GET', body, query, signal, headers, rawBody } = options;
  const hasJsonBody = body !== undefined;
  let res: Response;
  try {
    res = await fetch(apiUrl(`${path}${buildQuery(query)}`), {
      method,
      signal,
      headers: authHeaders({
        ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'application/json',
        ...headers,
      }),
      body: rawBody ?? (hasJsonBody ? JSON.stringify(body) : undefined),
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('Cannot reach ish-server. Check that the server is running.', 0);
  }
  if (!res.ok) {
    let detail: unknown;
    let message = `Request failed (HTTP ${res.status})`;
    const text = await res.text().catch(() => '');
    if (text) {
      try {
        detail = JSON.parse(text);
        const obj = detail as Record<string, unknown>;
        const msg = obj.error ?? obj.message ?? obj.detail;
        if (typeof msg === 'string' && msg) message = msg;
        else if (msg && typeof msg === 'object') message = JSON.stringify(msg);
      } catch {
        message = text.slice(0, 240) || message;
      }
    }
    throw new ApiError(message, res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

/* ----------------------------- SSE streaming ---------------------------- */

export interface SseEvent {
  event: string;
  data: unknown;
}

export function parseSseBlock(block: string): SseEvent | null {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
  }
  if (!dataLines.length) return null;
  const raw = dataLines.join('\n');
  let data: unknown = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // keep raw string
  }
  return { event, data };
}

/** Stream Server-Sent Events from an ish-server endpoint. */
export async function* streamSse(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): AsyncGenerator<SseEvent, void, void> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      method: options.method ?? 'POST',
      signal: options.signal,
      headers: authHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      }),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    throw new ApiError('Cannot reach ish-server. Check that the server is running.', 0);
  }
  if (!res.ok || !res.body) {
    let message = `Request failed (HTTP ${res.status})`;
    try {
      const json = (await res.json()) as Record<string, unknown>;
      const msg = json.error ?? json.message;
      if (typeof msg === 'string') message = msg;
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let index = buffer.indexOf('\n\n');
      while (index !== -1) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const parsed = parseSseBlock(block);
        if (parsed) yield parsed;
        index = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) {
      const parsed = parseSseBlock(buffer);
      if (parsed) yield parsed;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // stream already closed
    }
  }
}

/* -------------------------------- Helpers ------------------------------- */

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalizeAuditEntries(raw: unknown): AuditEntry[] {
  const obj = asRecord(raw);
  const candidate = obj.entries ?? obj.events ?? obj.audit ?? obj.logs ?? (Array.isArray(raw) ? raw : []);
  if (!Array.isArray(candidate)) return [];
  return candidate.map((entry) => {
    const e = asRecord(entry);
    return {
      ...e,
      id: String(e.id ?? e.entry_id ?? e.seq ?? ''),
      timestamp: typeof e.timestamp === 'number' ? e.timestamp : typeof e.created_at === 'number' ? e.created_at : undefined,
      action: String(e.action ?? e.event ?? e.kind ?? 'event'),
      actor: e.actor != null ? String(e.actor) : e.tenant != null ? String(e.tenant) : undefined,
      resource: e.resource != null ? String(e.resource) : e.target != null ? String(e.target) : undefined,
    } as AuditEntry;
  });
}

function normalizeQuotas(raw: unknown): TenantQuota[] {
  if (Array.isArray(raw)) return raw as TenantQuota[];
  const obj = asRecord(raw);
  const candidate = obj.quotas ?? obj.items ?? obj.tenants ?? [];
  return Array.isArray(candidate) ? (candidate as TenantQuota[]) : [];
}

function normalizeMaskResponse(raw: unknown): MaskTestResponse {
  const obj = asRecord(raw);
  const masked = obj.masked ?? obj.masked_text ?? obj.output ?? obj.result ?? obj.text ?? '';
  const matches = obj.matches ?? obj.findings ?? obj.redactions ?? [];
  return {
    ...obj,
    masked: typeof masked === 'string' ? masked : JSON.stringify(masked),
    matches: Array.isArray(matches) ? (matches as MaskTestResponse['matches']) : [],
  };
}

/* ---------------------------------- API --------------------------------- */

export const api = {
  status: () => ishFetch<StatusResponse>('/api/status'),

  traces: {
    list: (query: TraceListQuery = {}) => ishFetch<TraceListResponse>('/api/traces', { query }),
    get: async (id: string): Promise<TraceDetail> => {
      const res = await ishFetch<{ trace?: TraceDetail } & TraceDetail>(`/api/traces/${encodeURIComponent(id)}`);
      return (res.trace ?? res) as TraceDetail;
    },
    scores: async (id: string): Promise<Score[]> => {
      const res = await ishFetch<{ scores?: Score[] }>(`/api/traces/${encodeURIComponent(id)}/scores`);
      return res.scores ?? [];
    },
    addScore: (id: string, score: { name: string; value: number | boolean | string; comment?: string }) =>
      ishFetch<{ score?: Score } & Record<string, unknown>>(`/api/traces/${encodeURIComponent(id)}/scores`, {
        method: 'POST',
        body: { ...score, source: 'studio' },
      }),
  },

  analytics: {
    get: (query: { start_after?: number; start_before?: number } = {}) =>
      ishFetch<AnalyticsResponse>('/api/analytics', { query }),
  },

  sessions: {
    list: async (): Promise<SessionSummary[]> => {
      const res = await ishFetch<{ sessions?: SessionSummary[] }>('/api/sessions');
      return res.sessions ?? [];
    },
    get: (id: string) => ishFetch<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),
    fork: (id: string) =>
      ishFetch<{ session_id: string } & Record<string, unknown>>(`/api/sessions/${encodeURIComponent(id)}/fork`, {
        method: 'POST',
      }),
  },

  chat: (body: ChatRequest) => ishFetch<ChatDone>('/api/chat', { method: 'POST', body }),
  decide: (body: DecideRequest) => ishFetch<Record<string, unknown>>('/api/decide', { method: 'POST', body }),
  chatStream: (body: ChatRequest, signal?: AbortSignal) => streamSse('/api/chat/stream', { body, signal }),

  evaluations: {
    list: async (): Promise<EvaluationsListResponse> => {
      const res = await ishFetch<Partial<EvaluationsResponse>>('/api/evaluations');
      return { runs: res.runs ?? [], agent_metrics: res.agent_metrics ?? [] };
    },
    get: async (id: string): Promise<EvaluationRunDetail> => {
      const res = await ishFetch<{ run?: EvaluationRunDetail }>(`/api/evaluations/${encodeURIComponent(id)}`);
      return (res.run ?? res) as EvaluationRunDetail;
    },
  },

  workflows: {
    list: async (): Promise<WorkflowStep[]> => {
      const res = await ishFetch<{ workflows?: WorkflowStep[]; steps?: WorkflowStep[] }>('/api/workflows');
      return res.workflows ?? res.steps ?? [];
    },
    get: (id: string) => ishFetch<WorkflowDetail>(`/api/workflows/${encodeURIComponent(id)}`),
  },

  checkpoints: {
    list: async (): Promise<CheckpointItem[]> => {
      const res = await ishFetch<{ checkpoints?: CheckpointItem[] }>('/api/checkpoints');
      return res.checkpoints ?? [];
    },
    get: async (runId: string): Promise<CheckpointItem> => {
      const res = await ishFetch<{ checkpoint?: CheckpointItem } & CheckpointItem>(
        `/api/checkpoints/${encodeURIComponent(runId)}`,
      );
      return (res.checkpoint ?? res) as CheckpointItem;
    },
  },

  sideEffects: {
    list: async (): Promise<SideEffectIntent[]> => {
      const res = await ishFetch<{ intents?: SideEffectIntent[] }>('/api/side-effects');
      return res.intents ?? [];
    },
    reconcile: (id: string, status = 'reconciled') =>
      ishFetch<Record<string, unknown>>(`/api/side-effects/${encodeURIComponent(id)}/reconcile`, {
        method: 'POST',
        body: { status },
      }),
  },

  approvals: {
    list: async (): Promise<ApprovalRequest[]> => {
      const res = await ishFetch<{ approvals?: ApprovalRequest[] }>('/api/approvals');
      return res.approvals ?? [];
    },
    get: async (id: string): Promise<ApprovalRequest> => {
      const res = await ishFetch<{ approval?: ApprovalRequest } & ApprovalRequest>(
        `/api/approvals/${encodeURIComponent(id)}`,
      );
      return (res.approval ?? res) as ApprovalRequest;
    },
    resolve: (id: string, body: { decision: 'approve' | 'reject'; note: string }) =>
      ishFetch<Record<string, unknown>>(`/api/approvals/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        body,
      }),
  },

  blackboard: {
    list: async (search = ''): Promise<BlackboardEntry[]> => {
      const res = await ishFetch<{ entries?: BlackboardEntry[] }>('/api/blackboard', { query: { search } });
      return res.entries ?? [];
    },
    save: (body: { key: string; value: unknown; author?: string; expected_rev?: number }) =>
      ishFetch<{ entry?: BlackboardEntry } & Record<string, unknown>>('/api/blackboard', { method: 'POST', body }),
    remove: (key: string) =>
      ishFetch<Record<string, unknown>>('/api/blackboard', { method: 'DELETE', query: { key } }),
  },

  skills: {
    list: async (): Promise<Skill[]> => {
      const res = await ishFetch<{ skills?: Skill[] }>('/api/skills');
      return res.skills ?? [];
    },
    get: async (id: string): Promise<Skill> => {
      const res = await ishFetch<{ skill?: Skill } & Skill>(`/api/skills/${encodeURIComponent(id)}`);
      return (res.skill ?? res) as Skill;
    },
    create: (body: { id: string; name: string; description?: string; prompt: string }) =>
      ishFetch<Record<string, unknown>>('/api/skills', { method: 'POST', body }),
    update: (id: string, body: { name: string; description?: string; prompt: string }) =>
      ishFetch<Record<string, unknown>>(`/api/skills/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    remove: (id: string) =>
      ishFetch<Record<string, unknown>>(`/api/skills/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    revisions: async (id: string): Promise<SkillRevision[]> => {
      const res = await ishFetch<{ revisions?: SkillRevision[] }>(
        `/api/skills/${encodeURIComponent(id)}/revisions`,
      );
      return res.revisions ?? [];
    },
    rollback: (id: string, revisionId: string) =>
      ishFetch<Record<string, unknown>>(`/api/skills/${encodeURIComponent(id)}/rollback`, {
        method: 'POST',
        body: { revision_id: revisionId },
      }),
    commit: (body: Record<string, unknown>) =>
      ishFetch<Record<string, unknown>>('/api/skills/commit', { method: 'POST', body }),
  },

  keys: {
    list: async (): Promise<ApiKeyRecord[]> => {
      const res = await ishFetch<{ keys?: ApiKeyRecord[] }>('/api/auth/keys');
      return res.keys ?? [];
    },
    issue: (body: { name: string; tenant: string; role: string }) =>
      ishFetch<IssuedKeyResponse>('/api/auth/keys', { method: 'POST', body }),
    revoke: (prefix: string) =>
      ishFetch<Record<string, unknown>>(`/api/auth/keys/${encodeURIComponent(prefix)}`, { method: 'DELETE' }),
  },

  audit: {
    list: async (query: Record<string, QueryValue> = {}): Promise<AuditEntry[]> => {
      const raw = await ishFetch<unknown>('/api/audit', { query });
      return normalizeAuditEntries(raw);
    },
  },

  quotas: {
    list: async (): Promise<TenantQuota[]> => {
      const raw = await ishFetch<unknown>('/api/tenants/quotas');
      return normalizeQuotas(raw);
    },
    save: async (body: Record<string, unknown>): Promise<unknown> =>
      ishFetch<unknown>('/api/tenants/quotas', { method: 'POST', body }),
  },

  policy: {
    testMask: async (body: { text: string; patterns?: MaskPattern[] }): Promise<MaskTestResponse> => {
      const raw = await ishFetch<unknown>('/api/policy/test-mask', { method: 'POST', body });
      return normalizeMaskResponse(raw);
    },
  },

  blobs: {
    get: async (handle: string): Promise<unknown> => ishFetch<unknown>('/api/blobs', { query: { handle } }),
  },

  sandbox: () => ishFetch<Record<string, unknown>>('/api/sandbox'),
};

export type { _EvalList };
