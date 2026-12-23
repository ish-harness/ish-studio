/** Prompt template helpers. Supports {variable} and {{variable}} placeholders. */

const VARIABLE_RE = /\{\{\s*([a-zA-Z_][\w.-]*)\s*\}\}|\{\s*([a-zA-Z_][\w.-]*)\s*\}/g;

/** Return unique variable names in order of first appearance. */
export function extractVariables(template: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (!template) return out;
  for (const match of template.matchAll(VARIABLE_RE)) {
    const name = match[1] ?? match[2];
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

function stringifyValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Fill placeholders with values. Unknown variables keep their placeholder so
 * authors can see what is still missing.
 */
export function renderTemplate(template: string, values: Record<string, unknown>): string {
  if (!template) return '';
  return template.replace(VARIABLE_RE, (match, double: string | undefined, single: string | undefined) => {
    const name = double ?? single;
    if (!name) return match;
    if (!(name in values)) return match;
    return stringifyValue(values[name]);
  });
}

/** Variables that have no value provided. */
export function findMissingVariables(template: string, values: Record<string, unknown>): string[] {
  return extractVariables(template).filter((name) => !(name in values) || values[name] === undefined);
}

/** Highlight variable placeholders by splitting text into plain and variable parts. */
export function splitTemplateParts(template: string): { type: 'text' | 'variable'; text: string; name?: string }[] {
  const parts: { type: 'text' | 'variable'; text: string; name?: string }[] = [];
  let last = 0;
  if (!template) return parts;
  for (const match of template.matchAll(VARIABLE_RE)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ type: 'text', text: template.slice(last, index) });
    parts.push({ type: 'variable', text: match[0], name: match[1] ?? match[2] });
    last = index + match[0].length;
  }
  if (last < template.length) parts.push({ type: 'text', text: template.slice(last) });
  return parts;
}

/** Sample values for previewing a prompt without real data. */
export function sampleValues(variables: string[]): Record<string, string> {
  const samples: Record<string, string> = {
    input: 'My order #58231 arrived with a cracked screen. Can I get a replacement?',
    question: 'How many orders were delivered late last week?',
    output: 'I am sorry about the damaged screen. I have started a replacement for order #58231.',
    reference_output: 'Apologize and start a replacement for order #58231.',
    context: 'Order #58231 delivered 2026-12-18. Replacement window: 30 days.',
    customer_name: 'Maya',
    topic: 'billing',
    language: 'English',
  };
  const out: Record<string, string> = {};
  for (const name of variables) {
    out[name] = samples[name] ?? `<${name}>`;
  }
  return out;
}
