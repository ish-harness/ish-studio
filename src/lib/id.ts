/** Generate a short unique id with a readable prefix. */
export function uid(prefix = 'id'): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return `${prefix}_${c.randomUUID().slice(0, 8)}`;
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}`;
}

/** Simple stable slug from a display name. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}
