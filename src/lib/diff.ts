/** Line and word diff utilities built on a longest-common-subsequence pass. */

export type DiffOp = 'same' | 'add' | 'remove';

export interface DiffLine {
  type: DiffOp;
  text: string;
  aLine?: number;
  bLine?: number;
}

export interface WordDiffPart {
  type: DiffOp;
  text: string;
}

/** Compare two strings line-by-line. */
export function diffLines(a: string, b: string): DiffLine[] {
  const aLines = a === '' ? [] : a.replace(/\r\n/g, '\n').split('\n');
  const bLines = b === '' ? [] : b.replace(/\r\n/g, '\n').split('\n');
  const m = aLines.length;
  const n = bLines.length;
  if (m * n > 4_000_000) {
    // Too large for the DP table: emit a simple remove/add pair.
    return [
      ...aLines.map((text, i) => ({ type: 'remove' as const, text, aLine: i + 1 })),
      ...bLines.map((text, i) => ({ type: 'add' as const, text, bLine: i + 1 })),
    ];
  }
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = aLines[i] === bLines[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aLines[i] === bLines[j]) {
      out.push({ type: 'same', text: aLines[i], aLine: i + 1, bLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'remove', text: aLines[i], aLine: i + 1 });
      i++;
    } else {
      out.push({ type: 'add', text: bLines[j], bLine: j + 1 });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: 'remove', text: aLines[i], aLine: i + 1 });
    i++;
  }
  while (j < n) {
    out.push({ type: 'add', text: bLines[j], bLine: j + 1 });
    j++;
  }
  return out;
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number; unchanged: number } {
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const line of lines) {
    if (line.type === 'add') added++;
    else if (line.type === 'remove') removed++;
    else unchanged++;
  }
  return { added, removed, unchanged };
}

export function diffSummary(a: string, b: string): string {
  if (a === b) return 'No changes';
  const { added, removed } = diffStats(diffLines(a, b));
  return `+${added} −${removed}`;
}

/** Token-level diff (splits on whitespace, keeps separators). */
export function wordDiff(a: string, b: string): WordDiffPart[] {
  if (a === b) return a ? [{ type: 'same', text: a }] : [];
  const tokenize = (s: string) => s.match(/\s+|[^\s]+/g) ?? [];
  const at = tokenize(a);
  const bt = tokenize(b);
  const m = at.length;
  const n = bt.length;
  if (m * n > 4_000_000) {
    return [
      ...(a ? [{ type: 'remove' as const, text: a }] : []),
      ...(b ? [{ type: 'add' as const, text: b }] : []),
    ];
  }
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = at[i] === bt[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const raw: WordDiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (at[i] === bt[j]) {
      raw.push({ type: 'same', text: at[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'remove', text: at[i] });
      i++;
    } else {
      raw.push({ type: 'add', text: bt[j] });
      j++;
    }
  }
  while (i < m) raw.push({ type: 'remove', text: at[i++] });
  while (j < n) raw.push({ type: 'add', text: bt[j++] });
  // Merge adjacent parts with the same type for cleaner rendering.
  const merged: WordDiffPart[] = [];
  for (const part of raw) {
    const last = merged[merged.length - 1];
    if (last && last.type === part.type) last.text += part.text;
    else merged.push({ ...part });
  }
  return merged;
}
