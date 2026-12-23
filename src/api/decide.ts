import { api } from './client';
import type { DecideRequest, UsageInfo } from './types';
import { prettyJson } from '../lib/format';

export interface DecideInput extends DecideRequest {
  signal?: AbortSignal;
}

export interface DecideResult {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  latencyMs: number;
  raw: unknown;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function textFromContent(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const parts = value
      .map((part) => {
        if (typeof part === 'string') return part;
        const obj = asRecord(part);
        if (typeof obj.text === 'string') return obj.text;
        if (typeof obj.content === 'string') return obj.content;
        return '';
      })
      .filter(Boolean);
    if (parts.length) return parts.join('');
  }
  return null;
}

/** Pull assistant text out of any common decide response shape. */
export function extractDecideText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  const obj = asRecord(raw);
  const direct = textFromContent(obj.content) ?? textFromContent(obj.text) ?? textFromContent(obj.output_text);
  if (direct != null) return direct;
  if (typeof obj.output === 'string') return obj.output;
  if (typeof obj.response === 'string') return obj.response;
  const message = asRecord(obj.message);
  const fromMessage = textFromContent(message.content);
  if (fromMessage != null) return fromMessage;
  const data = asRecord(obj.data);
  if (Object.keys(data).length) {
    const nested = extractDecideText(data);
    if (nested) return nested;
  }
  const choices = obj.choices;
  if (Array.isArray(choices) && choices.length) {
    const first = asRecord(choices[0]);
    const choiceMessage = asRecord(first.message);
    const text = textFromContent(choiceMessage.content) ?? textFromContent(first.text);
    if (text != null) return text;
  }
  return prettyJson(raw);
}

export function buildDecidePayload(req: DecideInput): DecideRequest {
  const messages = req.messages?.length
    ? req.messages
    : [
        ...(req.system_prompt ? [{ role: 'system', content: req.system_prompt }] : []),
        ...(req.prompt ? [{ role: 'user', content: req.prompt }] : []),
      ];
  const payload: DecideRequest = {
    messages,
    prompt: req.prompt ?? req.messages?.filter((m) => m.role === 'user').map((m) => m.content).join('\n'),
    provider: req.provider,
    model: req.model,
    system_prompt: req.system_prompt,
    temperature: req.temperature,
    max_tokens: req.max_tokens,
    api_key: req.api_key,
    base_url: req.base_url,
    response_format: req.response_format,
  };
  for (const key of Object.keys(payload) as (keyof DecideRequest)[]) {
    if (payload[key] === undefined || payload[key] === '') delete payload[key];
  }
  return payload;
}

/** Single-turn model invocation through ish-server's configured providers. */
export async function decide(input: DecideInput): Promise<DecideResult> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const raw = await api.decide(buildDecidePayload(input));
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
  const obj = asRecord(raw);
  const data = asRecord(obj.data);
  const usage = asRecord(obj.usage ?? data.usage ?? obj) as UsageInfo & Record<string, unknown>;
  const promptTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0) || undefined;
  const completionTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0) || undefined;
  const totalTokens = Number(usage.total_tokens ?? 0) || (promptTokens && completionTokens ? promptTokens + completionTokens : undefined);
  const costUsd = Number(usage.cost_usd ?? usage.estimated_cost_usd ?? obj.cost_usd ?? data.cost_usd ?? 0) || undefined;
  const reportedLatency = Number(obj.latency_ms ?? data.latency_ms ?? 0);
  return {
    text: extractDecideText(raw),
    promptTokens,
    completionTokens,
    totalTokens,
    costUsd,
    latencyMs: reportedLatency > 0 ? reportedLatency : elapsed,
    raw,
  };
}

/** Parse a JSON object or array out of model text (handles fenced blocks). */
export function tryParseJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // find fenced block first
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // continue to brace scan
    }
  }
  const firstBrace = trimmed.search(/[{[]/);
  if (firstBrace === -1) return undefined;
  const open = trimmed[firstBrace];
  const close = open === '{' ? '}' : ']';
  const last = trimmed.lastIndexOf(close);
  if (last <= firstBrace) return undefined;
  try {
    return JSON.parse(trimmed.slice(firstBrace, last + 1));
  } catch {
    return undefined;
  }
}
