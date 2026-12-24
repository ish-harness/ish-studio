import { describe, expect, it } from 'vitest';
import {
  extractVariables,
  findMissingVariables,
  renderTemplate,
  sampleValues,
  splitTemplateParts,
} from '../template';

describe('extractVariables', () => {
  it('finds single and double brace variables once, in order', () => {
    expect(extractVariables('Hello {customer_name}, order {order_id}. Again {customer_name} {{extra}}')).toEqual([
      'customer_name',
      'order_id',
      'extra',
    ]);
  });

  it('handles empty and plain templates', () => {
    expect(extractVariables('')).toEqual([]);
    expect(extractVariables('no variables here')).toEqual([]);
  });

  it('ignores invalid variable names', () => {
    expect(extractVariables('{not valid} {1bad} {ok}')).toEqual(['ok']);
  });
});

describe('renderTemplate', () => {
  it('replaces provided values and stringifies objects', () => {
    expect(renderTemplate('Hi {name}, order {{order}}', { name: 'Maya', order: '#1' })).toBe('Hi Maya, order #1');
    expect(renderTemplate('{payload}', { payload: { a: 1 } })).toBe('{\n  "a": 1\n}');
    expect(renderTemplate('{count}', { count: 3 })).toBe('3');
    expect(renderTemplate('{missing}', { missing: null })).toBe('');
  });

  it('keeps unknown placeholders so authors see what is missing', () => {
    expect(renderTemplate('Hi {name}, order {order}', { name: 'Maya' })).toBe('Hi Maya, order {order}');
  });

  it('returns an empty string for an empty template', () => {
    expect(renderTemplate('', { a: 1 })).toBe('');
  });
});

describe('findMissingVariables', () => {
  it('lists variables without a value', () => {
    expect(findMissingVariables('{a} {b} {c}', { a: 'x', b: undefined })).toEqual(['b', 'c']);
    expect(findMissingVariables('{a}', { a: '' })).toEqual([]);
  });
});

describe('splitTemplateParts', () => {
  it('splits text and variable parts', () => {
    expect(splitTemplateParts('Hi {name}! {{count}} left')).toEqual([
      { type: 'text', text: 'Hi ' },
      { type: 'variable', text: '{name}', name: 'name' },
      { type: 'text', text: '! ' },
      { type: 'variable', text: '{{count}}', name: 'count' },
      { type: 'text', text: ' left' },
    ]);
  });

  it('handles templates without variables', () => {
    expect(splitTemplateParts('plain')).toEqual([{ type: 'text', text: 'plain' }]);
    expect(splitTemplateParts('')).toEqual([]);
  });
});

describe('sampleValues', () => {
  it('returns samples for known names and markers for unknown ones', () => {
    const values = sampleValues(['input', 'custom_field']);
    expect(values.input).toContain('order #58231');
    expect(values.custom_field).toBe('<custom_field>');
  });
});
