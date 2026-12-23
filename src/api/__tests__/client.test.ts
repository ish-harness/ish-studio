// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  api,
  apiUrl,
  authHeaders,
  buildQuery,
  clearStoredApiKey,
  getApiKey,
  ishFetch,
  parseSseBlock,
  setStoredApiKey,
  streamSse,
} from '../client';

function fakeResponse(status: number, body = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as unknown as Response;
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API key storage', () => {
  it('stores, reads and clears the key in sessionStorage', () => {
    expect(getApiKey()).toBe('');
    setStoredApiKey('ish_abc');
    expect(getApiKey()).toBe('ish_abc');
    expect(sessionStorage.getItem('ish.apiKey')).toBe('ish_abc');
    expect(authHeaders()).toEqual({ 'X-Ish-Key': 'ish_abc' });
    expect(authHeaders({ Accept: 'text/plain' })).toEqual({ 'X-Ish-Key': 'ish_abc', Accept: 'text/plain' });
    clearStoredApiKey();
    expect(getApiKey()).toBe('');
    expect(authHeaders()).toEqual({});
  });
});

describe('buildQuery', () => {
  it('serializes defined values and skips empty ones', () => {
    expect(buildQuery({ status: 'error', limit: 100, flag: true })).toBe('?status=error&limit=100&flag=true');
    expect(buildQuery({ status: '', limit: undefined, id: null })).toBe('');
    expect(buildQuery()).toBe('');
  });

  it('encodes special characters', () => {
    expect(buildQuery({ search: 'cracked screen & refund' })).toBe('?search=cracked+screen+%26+refund');
  });
});

describe('apiUrl', () => {
  it('keeps same-origin paths', () => {
    expect(apiUrl('/api/status')).toBe('/api/status');
  });
});

describe('ishFetch', () => {
  it('sends auth headers and parses JSON', async () => {
    setStoredApiKey('key-1');
    fetchMock.mockResolvedValue(fakeResponse(200, '{"ok":true}'));
    const data = await ishFetch<{ ok: boolean }>('/api/status', { query: { verbose: '1' } });
    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/status?verbose=1');
    expect(init.method).toBe('GET');
    expect(init.headers).toMatchObject({ 'X-Ish-Key': 'key-1', Accept: 'application/json' });
    expect(init.body).toBeUndefined();
  });

  it('serializes JSON bodies and sets the content type', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, '{"score":{}}'));
    await ishFetch('/api/traces/t1/scores', { method: 'POST', body: { name: 'quality', value: 1 } });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"name":"quality","value":1}');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('returns undefined for 204 and empty responses', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(204));
    expect(await ishFetch('/api/traces/t1/scores', { method: 'DELETE' })).toBeUndefined();
    fetchMock.mockResolvedValueOnce(fakeResponse(200, ''));
    expect(await ishFetch('/api/status')).toBeUndefined();
  });

  it('returns raw text for non-JSON responses', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, 'plain text'));
    expect(await ishFetch('/api/status')).toBe('plain text');
  });

  it('throws ApiError with the server message', async () => {
    fetchMock.mockResolvedValue(fakeResponse(401, '{"error":"Invalid API key"}'));
    await expect(ishFetch('/api/traces')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Invalid API key',
    });
    fetchMock.mockResolvedValue(fakeResponse(500, 'database is locked'));
    await expect(ishFetch('/api/traces')).rejects.toMatchObject({ status: 500, message: 'database is locked' });
  });

  it('throws ApiError with status 0 when the server is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const error = await ishFetch('/api/status').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toContain('Cannot reach ish-server');
  });

  it('rethrows aborts unchanged', async () => {
    const abort = new DOMException('The operation was aborted', 'AbortError');
    fetchMock.mockRejectedValue(abort);
    await expect(ishFetch('/api/status')).rejects.toBe(abort);
  });
});

describe('api adapters', () => {
  it('lists traces with query parameters', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, '{"traces":[],"total":0}'));
    const res = await api.traces.list({ status: 'error', limit: 50 });
    expect(res).toEqual({ traces: [], total: 0 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/traces?status=error&limit=50');
  });

  it('unwraps a trace detail response', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, '{"trace":{"trace_id":"t1","status":"completed"}}'));
    const trace = await api.traces.get('t1');
    expect(trace.trace_id).toBe('t1');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/traces/t1');
  });

  it('normalizes list wrappers', async () => {
    fetchMock.mockResolvedValueOnce(fakeResponse(200, '{"sessions":[{"session_id":"s1"}]}'));
    expect(await api.sessions.list()).toEqual([{ session_id: 's1' } as never]);
    fetchMock.mockResolvedValueOnce(fakeResponse(200, '{"intents":[{"id":"i1"}]}'));
    expect(await api.sideEffects.list()).toEqual([{ id: 'i1' } as never]);
    fetchMock.mockResolvedValueOnce(fakeResponse(200, '{"runs":[{"run_id":"r1"}],"agent_metrics":[]}'));
    expect((await api.evaluations.list()).runs).toEqual([{ run_id: 'r1' }]);
  });

  it('encodes ids in URLs', async () => {
    fetchMock.mockResolvedValue(fakeResponse(200, '{}'));
    await api.traces.scores('trace/with space');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/traces/trace%2Fwith%20space/scores');
  });
});

describe('parseSseBlock', () => {
  it('parses named events with JSON data', () => {
    expect(parseSseBlock('event: token\ndata: {"text":"Hi"}')).toEqual({ event: 'token', data: { text: 'Hi' } });
  });

  it('defaults to the message event and joins multi-line data', () => {
    expect(parseSseBlock('data: line one\ndata: line two')).toEqual({ event: 'message', data: 'line one\nline two' });
  });

  it('keeps non-JSON data as text', () => {
    expect(parseSseBlock('event: ping\ndata: pong')).toEqual({ event: 'ping', data: 'pong' });
  });

  it('returns null for comments and empty blocks', () => {
    expect(parseSseBlock(': keep-alive')).toBeNull();
    expect(parseSseBlock('')).toBeNull();
  });
});

describe('streamSse', () => {
  it('yields events split across chunks', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'event: token\ndata: {"text":"Hel',
      'lo"}\n\nevent: done\ndata: {"trace_id":"t1"}\n\n',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });
    fetchMock.mockResolvedValue({ ok: true, status: 200, body } as unknown as Response);
    const events = [];
    for await (const event of streamSse('/api/chat/stream', { body: { message: 'hi' } })) events.push(event);
    expect(events).toEqual([
      { event: 'token', data: { text: 'Hello' } },
      { event: 'done', data: { trace_id: 't1' } },
    ]);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'text/event-stream' });
    expect(init.body).toBe('{"message":"hi"}');
  });

  it('throws ApiError with the server message for failed streams', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ error: 'Rate limit exceeded' }),
    } as unknown as Response);
    const error = await (async () => {
      for await (const _event of streamSse('/api/chat/stream', { body: {} })) {
        // no events expected
      }
      return null;
    })().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(429);
    expect((error as ApiError).message).toBe('Rate limit exceeded');
  });
});
