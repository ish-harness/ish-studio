// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STORE_NAMES,
  clearAllStudioData,
  createStore,
  exportStudioData,
  exportStudioJson,
  importStudioData,
  resetIdbConnection,
} from '../studio/idb';

interface Row {
  id: string;
  title?: string;
}

let datasets: ReturnType<typeof createStore<Row>>;

beforeEach(async () => {
  vi.unstubAllGlobals();
  await resetIdbConnection();
  window.localStorage.clear();
  datasets = createStore<Row>('datasets');
  await clearAllStudioData();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('IndexedDB store adapter', () => {
  it('defines every Studio-owned store', () => {
    expect(STORE_NAMES).toEqual(
      expect.arrayContaining([
        'datasets',
        'examples',
        'prompts',
        'promptCommits',
        'evaluators',
        'experiments',
        'queues',
        'queueItems',
        'dashboards',
        'alerts',
        'automations',
        'insights',
        'modelConfigs',
        'savedViews',
        'settings',
      ]),
    );
  });

  it('puts, gets, lists and removes items', async () => {
    await datasets.put({ id: 'ds_1', title: 'Support QA' });
    await datasets.put({ id: 'ds_2', title: 'Analytics SQL' });
    expect(await datasets.get('ds_1')).toEqual({ id: 'ds_1', title: 'Support QA' });
    expect(await datasets.get('missing')).toBeUndefined();
    expect((await datasets.list()).map((row) => row.id).sort()).toEqual(['ds_1', 'ds_2']);

    await datasets.put({ id: 'ds_1', title: 'Support QA v2' });
    expect(await datasets.get('ds_1')).toEqual({ id: 'ds_1', title: 'Support QA v2' });

    await datasets.remove('ds_2');
    expect((await datasets.list()).map((row) => row.id)).toEqual(['ds_1']);
  });

  it('bulk puts, bulk removes and clears', async () => {
    await datasets.bulkPut([
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B' },
      { id: 'c', title: 'C' },
    ]);
    expect(await datasets.list()).toHaveLength(3);
    await datasets.bulkRemove(['a', 'c']);
    expect((await datasets.list()).map((row) => row.id)).toEqual(['b']);
    await datasets.clear();
    expect(await datasets.list()).toEqual([]);
  });

  it('emits an ish:repo event for each write', async () => {
    const listener = vi.fn();
    window.addEventListener('ish:repo', listener);
    await datasets.put({ id: 'x' });
    await datasets.bulkPut([{ id: 'y' }]);
    await datasets.remove('x');
    await datasets.clear();
    window.removeEventListener('ish:repo', listener);
    expect(listener).toHaveBeenCalledTimes(4);
    expect((listener.mock.calls[0][0] as CustomEvent<{ name: string }>).detail.name).toBe('datasets');
  });

  it('falls back to localStorage when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await resetIdbConnection();
    const views = createStore<Row>('savedViews');
    await views.put({ id: 'v1', title: 'Errors this week' });
    expect(JSON.parse(window.localStorage.getItem('ish.studio.savedViews') ?? '[]')).toEqual([
      { id: 'v1', title: 'Errors this week' },
    ]);
    expect(await views.list()).toEqual([{ id: 'v1', title: 'Errors this week' }]);
    await views.remove('v1');
    expect(JSON.parse(window.localStorage.getItem('ish.studio.savedViews') ?? '[]')).toEqual([]);
  });
});

describe('export and import', () => {
  it('round-trips Studio data through JSON', async () => {
    await datasets.put({ id: 'ds_1', title: 'Support QA' });
    const prompts = createStore<Row>('prompts');
    await prompts.put({ id: 'prompt_1', title: 'support-reply' });

    const exported = await exportStudioData();
    expect(exported.format).toBe('ish-studio-export');
    expect(exported.version).toBe(1);
    expect(exported.stores.datasets).toHaveLength(1);
    expect(exported.stores.prompts).toHaveLength(1);

    const json = await exportStudioJson();
    expect(JSON.parse(json).format).toBe('ish-studio-export');

    await clearAllStudioData();
    expect(await datasets.list()).toEqual([]);

    const result = await importStudioData(json);
    expect(result.imported).toBe(2);
    expect(await datasets.get('ds_1')).toEqual({ id: 'ds_1', title: 'Support QA' });
    expect(await prompts.get('prompt_1')).toEqual({ id: 'prompt_1', title: 'support-reply' });
  });

  it('merges imported rows with existing data', async () => {
    await datasets.put({ id: 'keep', title: 'Existing' });
    await importStudioData({
      format: 'ish-studio-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      stores: { datasets: [{ id: 'new', title: 'Imported' }] },
    });
    expect((await datasets.list()).map((row) => row.id).sort()).toEqual(['keep', 'new']);
  });

  it('rejects invalid input', async () => {
    await expect(importStudioData('{not json')).rejects.toThrow('The file is not valid JSON.');
    await expect(importStudioData('{"format":"other"}')).rejects.toThrow('The file is not an ISH Studio export.');
    await expect(importStudioData({} as never)).rejects.toThrow('The file is not an ISH Studio export.');
  });

  it('skips malformed rows and unknown stores on import', async () => {
    const result = await importStudioData({
      format: 'ish-studio-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      stores: {
        datasets: [{ id: 'ok' }, { title: 'no id' }, null, 'nope'],
        unknownStore: [{ id: 'ignored' }],
      },
    });
    expect(result.imported).toBe(1);
    expect(await datasets.list()).toEqual([{ id: 'ok' }]);
  });

  it('clears every Studio store', async () => {
    await datasets.put({ id: 'ds_1' });
    const prompts = createStore<Row>('prompts');
    await prompts.put({ id: 'p_1' });
    await clearAllStudioData();
    expect(await datasets.list()).toEqual([]);
    expect(await prompts.list()).toEqual([]);
  });
});
