import { describe, expect, it } from 'vitest';
import { parseCsv, parseCsvObjects, parseJsonl, toCsv, toJsonl } from '../csv';

describe('toCsv', () => {
  it('quotes values with commas, quotes and newlines', () => {
    const csv = toCsv([
      { id: '1', note: 'hello, world', quote: 'say "hi"', lines: 'a\nb' },
      { id: '2', note: '', quote: 'plain', lines: null },
    ]);
    expect(csv.split('\n')[0]).toBe('id,note,quote,lines');
    expect(csv).toContain('1,"hello, world","say ""hi""","a');
    expect(csv).toContain('2,,plain,');
  });

  it('serializes objects as JSON and respects column order', () => {
    const csv = toCsv([{ b: 1, a: { x: 1 } }], ['a', 'b']);
    expect(csv).toBe('a,b\n"{""x"":1}",1');
  });
});

describe('toJsonl', () => {
  it('writes one JSON object per line', () => {
    expect(toJsonl([{ a: 1 }, { b: 2 }])).toBe('{"a":1}\n{"b":2}');
  });
});

describe('parseCsv', () => {
  it('parses quoted fields, escaped quotes, embedded newlines and CRLF', () => {
    const rows = parseCsv('\uFEFFname,note\r\nMaya,"hello, ""friend"""\r\nNoah,"line one\nline two"\r\n');
    expect(rows).toEqual([
      ['name', 'note'],
      ['Maya', 'hello, "friend"'],
      ['Noah', 'line one\nline two'],
    ]);
  });

  it('ignores a trailing newline', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('returns an empty list for empty input', () => {
    expect(parseCsv('')).toEqual([]);
  });
});

describe('parseCsvObjects', () => {
  it('keys rows by the header and pads missing cells', () => {
    expect(parseCsvObjects('input,output\nwhy,answer\nonly')).toEqual([
      { input: 'why', output: 'answer' },
      { input: 'only', output: '' },
    ]);
  });

  it('returns an empty list when there is no data row', () => {
    expect(parseCsvObjects('a,b')).toEqual([]);
  });
});

describe('parseJsonl', () => {
  it('parses non-empty lines and skips blank lines', () => {
    expect(parseJsonl('{"a":1}\n\n  {"b":2}  \n')).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('throws for invalid JSON', () => {
    expect(() => parseJsonl('not json')).toThrow();
  });
});
