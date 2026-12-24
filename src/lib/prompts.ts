import type { Prompt, PromptCommit, PromptMessage } from '../api/studio/types';
import { uid } from './id';
import { extractVariables, renderTemplate, sampleValues } from './template';

export type PromptDraft = Pick<Prompt, 'name' | 'description' | 'type' | 'messages' | 'template' | 'variables' | 'tags'>;

/** Collect unique variable names from a chat or completion prompt. */
export function promptVariables(prompt: Pick<Prompt, 'type' | 'messages' | 'template'>): string[] {
  const seen = new Set<string>();
  const add = (text: string | null | undefined) => {
    for (const name of extractVariables(text ?? '')) seen.add(name);
  };
  if (prompt.type === 'chat') {
    for (const message of prompt.messages ?? []) add(message.content);
  } else {
    add(prompt.template);
  }
  // Chat prompts may keep a legacy template around; include it when present.
  if (prompt.type === 'chat' && prompt.template) add(prompt.template);
  return [...seen];
}

/** Render a prompt into chat messages. `placeholder` messages are skipped. */
export function promptToMessages(
  prompt: Pick<Prompt, 'type' | 'messages' | 'template'>,
  values: Record<string, unknown>,
): { role: string; content: string }[] {
  if (prompt.type === 'completion') {
    return [{ role: 'user', content: renderTemplate(prompt.template ?? '', values) }];
  }
  const messages = (prompt.messages ?? [])
    .filter((message) => message.role !== 'placeholder')
    .map((message) => ({
      role: message.role === 'tool' ? 'user' : message.role,
      content: renderTemplate(message.content ?? '', values),
    }));
  if (!messages.length && prompt.template) {
    return [{ role: 'user', content: renderTemplate(prompt.template, values) }];
  }
  return messages;
}

/** Render a prompt into one string (useful for previews, snippets, and diffs). */
export function promptToText(prompt: Pick<Prompt, 'type' | 'messages' | 'template'>, values?: Record<string, unknown>): string {
  if (prompt.type === 'completion') {
    return values ? renderTemplate(prompt.template ?? '', values) : prompt.template ?? '';
  }
  const messages = prompt.messages ?? [];
  if (!messages.length) return prompt.template ?? '';
  return messages
    .map((message) => {
      const content = values ? renderTemplate(message.content ?? '', values) : message.content ?? '';
      return `[${message.role}]\n${content}`;
    })
    .join('\n\n');
}

/** Unrendered text for any prompt-like draft. */
export function draftToText(prompt: Pick<Prompt, 'type' | 'messages' | 'template'>): string {
  return promptToText(prompt);
}

/** Text for a committed prompt version. */
export function promptCommitToText(commit: Pick<PromptCommit, 'type' | 'messages' | 'template'>): string {
  return promptToText(commit);
}

/** Build a commit snapshot from the current prompt fields. */
export function snapshotPromptToCommit(prompt: PromptDraft, message: string, version: number, author = 'studio'): PromptCommit {
  return {
    id: uid('pc'),
    promptId: '',
    version,
    type: prompt.type,
    messages: prompt.messages.map((item) => ({ ...item })),
    template: prompt.template,
    variables: promptVariables(prompt),
    tags: [...prompt.tags],
    message: message.trim() || `Version ${version}`,
    author,
    createdAt: Date.now(),
  };
}

/** Preview a prompt rendered with sample values. */
export function renderPromptWithSamples(prompt: Pick<Prompt, 'type' | 'messages' | 'template'>): {
  values: Record<string, string>;
  messages: { role: string; content: string }[];
  text: string;
} {
  const variables = promptVariables(prompt);
  const values = sampleValues(variables);
  return {
    values,
    messages: promptToMessages(prompt, values),
    text: promptToText(prompt, values),
  };
}

/** Escape a value for embedding inside a JS template literal. */
function escapeTemplateLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

function escapeSingleQuoted(value: string): string {
  return value.replace(/'/g, "'\\''");
}

function pythonString(value: string): string {
  return JSON.stringify(value);
}

function sampleRequest(prompt: Pick<Prompt, 'type' | 'messages' | 'template'>): {
  systemPrompt: string;
  message: string;
  variables: string[];
} {
  const variables = promptVariables(prompt);
  const values = sampleValues(variables);
  if (prompt.type === 'completion') {
    return { systemPrompt: '', message: renderTemplate(prompt.template ?? '', values), variables };
  }
  const messages = prompt.messages ?? [];
  const systemPrompt = messages
    .filter((message) => message.role === 'system')
    .map((message) => renderTemplate(message.content ?? '', values))
    .join('\n\n');
  const userParts = messages
    .filter((message) => message.role !== 'system' && message.role !== 'placeholder')
    .map((message) => renderTemplate(message.content ?? '', values))
    .filter(Boolean);
  return { systemPrompt, message: userParts.join('\n\n') || values.input || '', variables };
}

/**
 * Generate a code snippet that runs the prompt through ish-server's
 * streaming chat endpoint. Values are rendered with sample data.
 */
export function promptSnippet(prompt: Pick<Prompt, 'type' | 'messages' | 'template'>, kind: 'curl' | 'typescript' | 'python' | 'sdk'): string {
  const { systemPrompt, message } = sampleRequest(prompt);
  const payload: Record<string, unknown> = {
    provider: 'mock',
    model: 'mock',
    temperature: 0.2,
    max_turns: 4,
    ...(systemPrompt ? { system_prompt: systemPrompt } : {}),
    message,
  };
  const json = JSON.stringify(payload, null, 2);

  if (kind === 'curl') {
    return [
      '# Replace the sample values and provider before running.',
      'curl -N -X POST "${ISH_SERVER_URL:-http://127.0.0.1:8080}/api/chat/stream" \\',
      '  -H "Content-Type: application/json" \\',
      '  -H "Accept: text/event-stream" \\',
      '  -H "X-Ish-Key: ${ISH_API_KEY}" \\',
      `  -d '${escapeSingleQuoted(json)}'`,
      '',
    ].join('\n');
  }

  if (kind === 'typescript') {
    return [
      '// Node 18+ — set ISH_SERVER_URL and ISH_API_KEY in the environment.',
      'const serverUrl = process.env.ISH_SERVER_URL ?? "http://127.0.0.1:8080";',
      '',
      'const response = await fetch(`${serverUrl}/api/chat/stream`, {',
      '  method: "POST",',
      '  headers: {',
      '    "Content-Type": "application/json",',
      '    Accept: "text/event-stream",',
      '    "X-Ish-Key": process.env.ISH_API_KEY ?? "",',
      '  },',
      '  body: JSON.stringify({',
      '    provider: "mock",',
      '    model: "mock",',
      '    temperature: 0.2,',
      '    max_turns: 4,',
      ...(systemPrompt ? [`    system_prompt: \`${escapeTemplateLiteral(systemPrompt)}\`,`] : []),
      `    message: \`${escapeTemplateLiteral(message)}\`,`,
      '  }),',
      '});',
      '',
      'if (!response.ok) throw new Error(`Request failed: ${response.status} ${await response.text()}`);',
      '',
      'const reader = response.body!.getReader();',
      'const decoder = new TextDecoder();',
      'for (;;) {',
      '  const { value, done } = await reader.read();',
      '  if (done) break;',
      '  process.stdout.write(decoder.decode(value, { stream: true }));',
      '}',
      '',
    ].join('\n');
  }

  if (kind === 'python') {
    return [
      'import json',
      'import os',
      '',
      'import requests',
      '',
      'url = f"{os.environ.get(\'ISH_SERVER_URL\', \'http://127.0.0.1:8080\')}/api/chat/stream"',
      'payload = {',
      '    "provider": "mock",',
      '    "model": "mock",',
      '    "temperature": 0.2,',
      '    "max_turns": 4,',
      ...(systemPrompt ? [`    "system_prompt": ${pythonString(systemPrompt)},`] : []),
      `    "message": ${pythonString(message)},`,
      '}',
      'headers = {',
      '    "Content-Type": "application/json",',
      '    "Accept": "text/event-stream",',
      '    "X-Ish-Key": os.environ.get("ISH_API_KEY", ""),',
      '}',
      '',
      'with requests.post(url, json=payload, headers=headers, stream=True) as response:',
      '    response.raise_for_status()',
      '    for line in response.iter_lines(decode_unicode=True):',
      '        if line:',
      '            print(line)',
      '',
    ].join('\n');
  }

  // Non-streaming JSON call.
  return [
    '// Non-streaming call — returns the final assistant message as JSON.',
    'const serverUrl = process.env.ISH_SERVER_URL ?? "http://127.0.0.1:8080";',
    '',
    'const response = await fetch(`${serverUrl}/api/chat`, {',
    '  method: "POST",',
    '  headers: {',
    '    "Content-Type": "application/json",',
    '    "X-Ish-Key": process.env.ISH_API_KEY ?? "",',
    '  },',
    '  body: JSON.stringify({',
    '    provider: "mock",',
    '    model: "mock",',
    '    temperature: 0.2,',
    '    max_turns: 4,',
    ...(systemPrompt ? [`    system_prompt: \`${escapeTemplateLiteral(systemPrompt)}\`,`] : []),
    `    message: \`${escapeTemplateLiteral(message)}\`,`,
    '  }),',
    '});',
    '',
    'if (!response.ok) throw new Error(await response.text());',
    'const result = await response.json();',
    'console.log(result.content ?? result);',
    '',
  ].join('\n');
}

/** Build prompt message helper for editor UIs. */
export function createPromptMessage(role: PromptMessage['role'] = 'user'): PromptMessage {
  return { role, content: '' };
}

/** Convert an arbitrary example inputs object into template values. */
export function exampleValues(inputs: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const values: Record<string, unknown> = { ...(inputs ?? {}) };
  if (!('input' in values)) {
    const firstString = Object.values(values).find((value) => typeof value === 'string');
    values.input = typeof firstString === 'string' ? firstString : JSON.stringify(values);
  }
  return values;
}

/** Best-effort text for an example input/output record. */
export function recordToText(record: Record<string, unknown> | null | undefined, preferredKeys: string[] = []): string {
  if (!record) return '';
  for (const key of preferredKeys) {
    if (typeof record[key] === 'string') return record[key] as string;
  }
  const first = Object.values(record).find((value) => typeof value === 'string');
  if (typeof first === 'string') return first;
  return JSON.stringify(record);
}
