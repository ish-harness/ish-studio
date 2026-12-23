import { describe, expect, it } from 'vitest';
import { diffLines, diffStats, diffSummary, wordDiff } from '../diff';

describe('diffLines', () => {
  it('marks identical input as unchanged', () => {
    const lines = diffLines('a\nb\nc', 'a\nb\nc');
    expect(lines.every((line) => line.type === 'same')).toBe(true);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatchObject({ text: 'b', aLine: 2, bLine: 2 });
  });

  it('marks removed and added lines', () => {
    const lines = diffLines('keep\nold', 'keep\nnew');
    expect(lines.filter((line) => line.type === 'same').map((line) => line.text)).toEqual(['keep']);
    expect(lines.filter((line) => line.type === 'remove').map((line) => line.text)).toEqual(['old']);
    expect(lines.filter((line) => line.type === 'add').map((line) => line.text)).toEqual(['new']);
    expect(diffStats(lines)).toEqual({ added: 1, removed: 1, unchanged: 1 });
  });

  it('handles pure insertion and deletion', () => {
    expect(diffLines('', 'one\ntwo').map((line) => line.type)).toEqual(['add', 'add']);
    expect(diffLines('one\ntwo', '').map((line) => line.type)).toEqual(['remove', 'remove']);
  });

  it('normalizes CRLF input', () => {
    const lines = diffLines('a\r\nb', 'a\nb');
    expect(lines.every((line) => line.type === 'same')).toBe(true);
  });

  it('summarizes the change count', () => {
    expect(diffSummary('same', 'same')).toBe('No changes');
    expect(diffSummary('keep\nold', 'keep\nnew')).toBe('+1 −1');
  });
});

describe('wordDiff', () => {
  it('returns a single unchanged part for identical text', () => {
    expect(wordDiff('hello world', 'hello world')).toEqual([{ type: 'same', text: 'hello world' }]);
    expect(wordDiff('', '')).toEqual([]);
  });

  it('highlights changed words and reconstructs both sides', () => {
    const a = 'Sorry about the cracked screen.';
    const b = 'Sorry for the damaged screen.';
    const parts = wordDiff(a, b);
    expect(parts.some((part) => part.type === 'add' && part.text.includes('for'))).toBe(true);
    expect(parts.some((part) => part.type === 'remove' && part.text.includes('about'))).toBe(true);
    const rebuiltA = parts
      .filter((part) => part.type !== 'add')
      .map((part) => part.text)
      .join('');
    const rebuiltB = parts
      .filter((part) => part.type !== 'remove')
      .map((part) => part.text)
      .join('');
    expect(rebuiltA).toBe(a);
    expect(rebuiltB).toBe(b);
  });

  it('merges adjacent parts of the same type', () => {
    const parts = wordDiff('a b c', 'a x c');
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i].type).not.toBe(parts[i - 1].type);
    }
  });
});
