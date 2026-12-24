import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Database, Download, FileUp, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { useRepoList } from '../../api/studio/hooks';
import { datasetsRepo, examplesRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { Dataset, DatasetKind, Example } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CodeEditor } from '../../components/ui/CodeEditor';
import { DataTable } from '../../components/ui/DataTable';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownTrigger } from '../../components/ui/Dropdown';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { downloadText, parseCsvObjects, toCsv, toJsonl } from '../../lib/csv';
import { formatDateTime, formatNumber, parseMaybeJson, prettyJson, timeAgo, truncate } from '../../lib/format';
import { uid, slugify } from '../../lib/id';
import { useQueryState } from '../../lib/useQueryState';

type ImportFormat = 'jsonl' | 'csv' | 'json';

interface DatasetDraft {
  name: string;
  description: string;
  kind: DatasetKind;
  splits: string;
  schema: string;
}

interface ExampleDraft {
  split: string;
  inputs: string;
  outputs: string;
  metadata: string;
}

interface DatasetDialogState {
  editingId: string | null;
  draft: DatasetDraft;
}

interface ExampleDialogState {
  editingId: string | null;
  draft: ExampleDraft;
  error: string;
}

const KIND_TONES: Record<DatasetKind, BadgeTone> = { chat: 'accent', kv: 'info', llm: 'violet' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSplits(value: string): string[] {
  const parts = value
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const unique = [...new Set(parts)];
  return unique.length ? unique : ['test'];
}

function parseObjectField(text: string, label: string, required: boolean): Record<string, unknown> | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    if (required) throw new Error(`${label} is required.`);
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
  if (!isRecord(parsed)) throw new Error(`${label} must be a JSON object.`);
  return parsed;
}

function recordPreview(record: Record<string, unknown> | null | undefined, preferred: string[]): string {
  if (!record) return '';
  for (const key of preferred) {
    if (typeof record[key] === 'string' && (record[key] as string).trim()) return record[key] as string;
  }
  return prettyJson(record).replace(/\s+/g, ' ').trim();
}

function inputPreview(example: Example): string {
  return recordPreview(example.inputs, ['input', 'question', 'prompt', 'query', 'text']) || '—';
}

function outputPreview(example: Example): string {
  if (!example.outputs) return '—';
  return recordPreview(example.outputs, ['output', 'answer', 'reference_output', 'expected', 'sql', 'completion']) || '—';
}

function normalizeImportRow(row: Record<string, unknown>): {
  inputs: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
} {
  const r: Record<string, unknown> = { ...row };
  let inputs: Record<string, unknown> = {};

  if ('inputs' in r) {
    const raw = r.inputs;
    if (isRecord(raw)) inputs = raw;
    else if (typeof raw === 'string' && raw.trim()) {
      const parsed = parseMaybeJson(raw);
      inputs = isRecord(parsed) ? parsed : { input: raw };
    }
  }
  if (Object.keys(inputs).length === 0) {
    for (const [key, value] of Object.entries(r)) {
      if (['inputs', 'outputs', 'output', 'reference_output', 'expected', 'metadata', 'split'].includes(key)) continue;
      if (value !== '' && value !== undefined && value !== null) inputs[key] = value;
    }
    if (Object.keys(inputs).length === 0 && typeof r.text === 'string' && r.text.trim()) inputs = { input: r.text };
  }

  let outputs: Record<string, unknown> | undefined;
  if ('outputs' in r) {
    const raw = r.outputs;
    if (isRecord(raw)) outputs = raw;
    else if (typeof raw === 'string' && raw.trim()) {
      const parsed = parseMaybeJson(raw);
      outputs = isRecord(parsed) ? parsed : { output: raw };
    }
  }
  if (!outputs) {
    for (const key of ['output', 'reference_output', 'expected']) {
      const value = r[key];
      if (typeof value === 'string' && value.trim()) {
        outputs = { output: value };
        break;
      }
      if (isRecord(value)) {
        outputs = value;
        break;
      }
    }
  }

  let metadata: Record<string, unknown> | undefined;
  if ('metadata' in r) {
    const raw = r.metadata;
    if (isRecord(raw)) metadata = raw;
    else if (typeof raw === 'string' && raw.trim()) {
      const parsed = parseMaybeJson(raw);
      if (isRecord(parsed)) metadata = parsed;
    }
  }
  return { inputs, outputs, metadata };
}

function parseImportRows(format: ImportFormat, text: string): { rows: Record<string, unknown>[]; errors: string[] } {
  if (!text.trim()) throw new Error('Paste data first.');
  const rows: Record<string, unknown>[] = [];
  const errors: string[] = [];
  if (format === 'jsonl') {
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line, index) => {
        try {
          const value: unknown = JSON.parse(line);
          if (isRecord(value)) rows.push(value);
          else errors.push(`Line ${index + 1}: expected a JSON object`);
        } catch {
          errors.push(`Line ${index + 1}: invalid JSON`);
        }
      });
    return { rows, errors };
  }
  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('The pasted text is not valid JSON.');
    }
    const list = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.examples) ? parsed.examples : null;
    if (!list) throw new Error('Expected a JSON array of examples or an object with an "examples" array.');
    list.forEach((value, index) => {
      if (isRecord(value)) rows.push(value);
      else errors.push(`Item ${index + 1}: expected an object`);
    });
    return { rows, errors };
  }
  const objects = parseCsvObjects(text);
  if (!objects.length) throw new Error('No CSV rows found. Include a header row and at least one data row.');
  return { rows: objects, errors };
}

export function DatasetsPage() {
  const [selectedId, setSelectedId] = useQueryState<string>('dataset', '');
  const { items: datasets, loading: datasetsLoading } = useRepoList(datasetsRepo);
  const { items: allExamples } = useRepoList(examplesRepo);

  const [search, setSearch] = useState('');
  const [exampleSearch, setExampleSearch] = useState('');
  const [splitFilter, setSplitFilter] = useState('all');
  const [seeding, setSeeding] = useState(false);
  const [datasetDialog, setDatasetDialog] = useState<DatasetDialogState | null>(null);
  const [exampleDialog, setExampleDialog] = useState<ExampleDialogState | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<ImportFormat>('jsonl');
  const [importSplit, setImportSplit] = useState('');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [deletingDataset, setDeletingDataset] = useState<Dataset | null>(null);
  const [deletingExample, setDeletingExample] = useState<Example | null>(null);

  const dataset = datasets.find((entry) => entry.id === selectedId);

  useEffect(() => {
    if (!selectedId && datasets.length) setSelectedId(datasets[0].id);
  }, [datasets, selectedId, setSelectedId]);

  useEffect(() => {
    setExampleSearch('');
    setSplitFilter('all');
  }, [selectedId]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const example of allExamples) map.set(example.datasetId, (map.get(example.datasetId) ?? 0) + 1);
    return map;
  }, [allExamples]);

  const examples = useMemo(
    () => (dataset ? allExamples.filter((example) => example.datasetId === dataset.id) : []),
    [allExamples, dataset],
  );

  const filteredExamples = useMemo(() => {
    const term = exampleSearch.trim().toLowerCase();
    return examples
      .filter((example) => splitFilter === 'all' || example.split === splitFilter)
      .filter((example) => {
        if (!term) return true;
        return `${inputPreview(example)} ${outputPreview(example)} ${JSON.stringify(example.inputs)} ${JSON.stringify(example.outputs ?? {})}`
          .toLowerCase()
          .includes(term);
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [examples, exampleSearch, splitFilter]);

  const filteredDatasets = useMemo(() => {
    const term = search.trim().toLowerCase();
    return datasets
      .filter((entry) => !term || `${entry.name} ${entry.description} ${entry.kind}`.toLowerCase().includes(term))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [datasets, search]);

  async function loadStarter() {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', { description: err instanceof Error ? err.message : String(err), tone: 'error' });
    } finally {
      setSeeding(false);
    }
  }

  function openNewDataset() {
    setDatasetDialog({
      editingId: null,
      draft: { name: '', description: '', kind: 'chat', splits: 'train, test', schema: '' },
    });
  }

  function openEditDataset(entry: Dataset) {
    setDatasetDialog({
      editingId: entry.id,
      draft: {
        name: entry.name,
        description: entry.description ?? '',
        kind: entry.kind,
        splits: entry.splits.join(', '),
        schema: entry.schema ?? '',
      },
    });
  }

  async function saveDataset() {
    if (!datasetDialog) return;
    const { draft, editingId } = datasetDialog;
    const name = draft.name.trim();
    if (!name) {
      toast('Dataset name is required', { tone: 'error' });
      return;
    }
    const existing = editingId ? datasets.find((entry) => entry.id === editingId) : undefined;
    const now = Date.now();
    const entry: Dataset = {
      id: existing?.id ?? uid('ds'),
      name,
      description: draft.description.trim(),
      kind: draft.kind,
      schema: draft.schema.trim() || undefined,
      splits: parseSplits(draft.splits),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await datasetsRepo.put(entry);
    setDatasetDialog(null);
    setSelectedId(entry.id);
    toast(existing ? 'Dataset updated' : 'Dataset created', { description: entry.name, tone: 'success' });
  }

  async function confirmDeleteDataset() {
    if (!deletingDataset) return;
    const ids = allExamples.filter((example) => example.datasetId === deletingDataset.id).map((example) => example.id);
    if (ids.length) await examplesRepo.bulkRemove(ids);
    await datasetsRepo.remove(deletingDataset.id);
    if (selectedId === deletingDataset.id) {
      const next = datasets.find((entry) => entry.id !== deletingDataset.id);
      setSelectedId(next?.id ?? '');
    }
    toast('Dataset deleted', { description: deletingDataset.name });
    setDeletingDataset(null);
  }

  function openAddExample() {
    if (!dataset) return;
    setExampleDialog({
      editingId: null,
      draft: { split: dataset.splits[0] ?? 'test', inputs: '{\n  "input": ""\n}', outputs: '', metadata: '' },
      error: '',
    });
  }

  function openEditExample(example: Example) {
    setExampleDialog({
      editingId: example.id,
      draft: {
        split: example.split,
        inputs: prettyJson(example.inputs),
        outputs: example.outputs ? prettyJson(example.outputs) : '',
        metadata: example.metadata ? prettyJson(example.metadata) : '',
      },
      error: '',
    });
  }

  async function saveExample() {
    if (!exampleDialog || !dataset) return;
    const { draft, editingId } = exampleDialog;
    try {
      const inputs = parseObjectField(draft.inputs, 'Inputs', true)!;
      const outputs = parseObjectField(draft.outputs, 'Outputs', false);
      const metadata = parseObjectField(draft.metadata, 'Metadata', false);
      const existing = editingId ? allExamples.find((example) => example.id === editingId) : undefined;
      const split = draft.split.trim() || dataset.splits[0] || 'test';
      const example: Example = {
        id: existing?.id ?? uid('ex'),
        datasetId: dataset.id,
        split,
        inputs,
        outputs: outputs ?? null,
        metadata: metadata ?? null,
        createdAt: existing?.createdAt ?? Date.now(),
      };
      await examplesRepo.put(example);
      if (!dataset.splits.includes(split)) {
        await datasetsRepo.put({ ...dataset, splits: [...dataset.splits, split], updatedAt: Date.now() });
      }
      setExampleDialog(null);
      toast(existing ? 'Example updated' : 'Example added', { tone: 'success' });
    } catch (err) {
      setExampleDialog({ ...exampleDialog, error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function confirmDeleteExample() {
    if (!deletingExample) return;
    await examplesRepo.remove(deletingExample.id);
    toast('Example deleted');
    setDeletingExample(null);
  }

  function openImport() {
    if (!dataset) return;
    setImportFormat('jsonl');
    setImportSplit(dataset.splits[0] ?? 'test');
    setImportText('');
    setImportError('');
    setImportOpen(true);
  }

  async function runImport() {
    if (!dataset) return;
    setImportError('');
    try {
      const { rows, errors } = parseImportRows(importFormat, importText);
      if (!rows.length) throw new Error(errors.length ? `No valid rows. ${errors[0]}` : 'No rows to import.');
      const split = importSplit.trim() || dataset.splits[0] || 'test';
      const now = Date.now();
      const created: Example[] = rows.map((row, index) => {
        const normalized = normalizeImportRow(row);
        return {
          id: uid('ex'),
          datasetId: dataset.id,
          split,
          inputs: normalized.inputs,
          outputs: normalized.outputs ?? null,
          metadata: normalized.metadata ?? null,
          createdAt: now + index,
        };
      });
      await examplesRepo.bulkPut(created);
      if (!dataset.splits.includes(split)) {
        await datasetsRepo.put({ ...dataset, splits: [...dataset.splits, split], updatedAt: now });
      }
      toast(`${created.length} example${created.length === 1 ? '' : 's'} imported`, {
        description: errors.length ? `${errors.length} row(s) skipped: ${errors[0]}` : undefined,
        tone: 'success',
      });
      setImportOpen(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  }

  function exportExamples(entry: Dataset, format: 'jsonl' | 'csv') {
    const rows = allExamples.filter((example) => example.datasetId === entry.id);
    if (!rows.length) {
      toast('No examples to export', { tone: 'info' });
      return;
    }
    const base = slugify(entry.name) || 'dataset';
    if (format === 'jsonl') {
      const payload = toJsonl(
        rows.map((example) => ({
          split: example.split,
          inputs: example.inputs,
          outputs: example.outputs ?? null,
          metadata: example.metadata ?? null,
        })),
      );
      downloadText(`${base}.jsonl`, payload, 'application/x-ndjson');
    } else {
      const payload = toCsv(
        rows.map((example) => ({
          split: example.split,
          inputs: JSON.stringify(example.inputs),
          outputs: example.outputs ? JSON.stringify(example.outputs) : '',
          metadata: example.metadata ? JSON.stringify(example.metadata) : '',
        })),
      );
      downloadText(`${base}.csv`, payload, 'text/csv;charset=utf-8');
    }
    toast(`Exported ${rows.length} examples`, { tone: 'success' });
  }

  const columns = useMemo<ColumnDef<Example, any>[]>(
    () => [
      {
        id: 'index',
        header: '#',
        size: 44,
        enableSorting: false,
        cell: ({ row }) => <span className="font-mono text-[11px] text-fg-3">{row.index + 1}</span>,
      },
      {
        id: 'split',
        header: 'Split',
        accessorFn: (row) => row.split,
        size: 100,
        cell: ({ row }) => <Badge tone="outline">{row.original.split}</Badge>,
      },
      {
        id: 'input',
        header: 'Input',
        accessorFn: (row) => inputPreview(row),
        cell: ({ row }) => (
          <span className="font-medium text-fg" title={inputPreview(row.original)}>
            {truncate(inputPreview(row.original), 120)}
          </span>
        ),
      },
      {
        id: 'output',
        header: 'Output / reference',
        accessorFn: (row) => outputPreview(row),
        cell: ({ row }) => <span title={outputPreview(row.original)}>{truncate(outputPreview(row.original), 110)}</span>,
      },
      {
        id: 'created',
        header: 'Created',
        accessorFn: (row) => row.createdAt,
        size: 130,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-[11.5px] text-fg-3">{formatDateTime(row.original.createdAt / 1000)}</span>
        ),
      },
      {
        id: 'actions',
        header: '',
        size: 84,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Edit example"
              title="Edit example"
              onClick={(event) => {
                event.stopPropagation();
                openEditExample(row.original);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete example"
              title="Delete example"
              onClick={(event) => {
                event.stopPropagation();
                setDeletingExample(row.original);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  const importPlaceholder =
    importFormat === 'csv'
      ? 'input,context,output\n"What is my order status?","Order #123 shipped","Order #123 shipped today."'
      : importFormat === 'json'
        ? '[\n  { "inputs": { "input": "..." }, "outputs": { "output": "..." } }\n]'
        : '{"inputs":{"input":"..."},"outputs":{"output":"..."}}';

  return (
    <div>
      <PageHeader
        title="Datasets"
        description="Curate evaluation examples, import rows, and feed traces back into your golden sets."
        actions={
          <>
            {!datasets.length && (
              <Button variant="secondary" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            )}
            <Button variant="primary" onClick={openNewDataset}>
              <Plus className="h-3.5 w-3.5" /> New dataset
            </Button>
          </>
        }
      />

      {datasetsLoading && !datasets.length ? (
        <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="skeleton h-40" />
          <div className="skeleton h-72" />
        </div>
      ) : !datasets.length ? (
        <EmptyState
          icon={<Database className="h-5 w-5" />}
          title="No datasets yet"
          description="Create a dataset to collect test inputs, reference outputs, and splits for experiments and annotation reviews."
          action={
            <>
              <Button variant="primary" onClick={openNewDataset}>
                <Plus className="h-3.5 w-3.5" /> New dataset
              </Button>
              <Button variant="secondary" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> Load starter content
              </Button>
            </>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <Card className="h-fit p-3 lg:sticky lg:top-[72px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search datasets"
                aria-label="Search datasets"
                className="pl-8"
              />
            </div>
            <div className="mt-2.5 flex flex-col gap-1">
              {filteredDatasets.map((entry) => {
                const active = entry.id === selectedId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedId(entry.id)}
                    aria-pressed={active}
                    className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                      active ? 'border-accent/40 bg-accent-soft/60' : 'border-transparent hover:bg-surface-2'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-fg">{entry.name}</span>
                      <Badge tone={KIND_TONES[entry.kind]}>{entry.kind}</Badge>
                    </div>
                    {entry.description && (
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-fg-3">{entry.description}</p>
                    )}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-fg-3">
                      <span>
                        {formatNumber(counts.get(entry.id) ?? 0)} example{(counts.get(entry.id) ?? 0) === 1 ? '' : 's'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{entry.splits.join(', ')}</span>
                    </p>
                  </button>
                );
              })}
              {!filteredDatasets.length && <p className="px-2 py-6 text-center text-xs text-fg-3">No datasets match “{search}”.</p>}
            </div>
          </Card>

          {!dataset ? (
            <EmptyState compact title="Select a dataset" description="Choose a dataset from the list to view its examples." />
          ) : (
            <Card className="min-w-0 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-fg">{dataset.name}</h2>
                    <Badge tone={KIND_TONES[dataset.kind]}>{dataset.kind}</Badge>
                  </div>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-3">
                    {dataset.description || 'No description yet. Edit the dataset to add one.'}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {dataset.splits.map((split) => (
                      <Badge key={split} tone="outline">
                        {split}
                      </Badge>
                    ))}
                    <span className="text-[11px] text-fg-3">Updated {timeAgo(dataset.updatedAt / 1000)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant="primary" size="sm" onClick={openAddExample}>
                    <Plus className="h-3.5 w-3.5" /> Add example
                  </Button>
                  <Button variant="secondary" size="sm" onClick={openImport}>
                    <FileUp className="h-3.5 w-3.5" /> Import
                  </Button>
                  <DropdownMenu>
                    <DropdownTrigger asChild>
                      <Button variant="secondary" size="sm">
                        <Download className="h-3.5 w-3.5" /> Export
                      </Button>
                    </DropdownTrigger>
                    <DropdownContent align="end">
                      <DropdownLabel>Export examples</DropdownLabel>
                      <DropdownItem onSelect={() => exportExamples(dataset, 'jsonl')}>JSONL (.jsonl)</DropdownItem>
                      <DropdownItem onSelect={() => exportExamples(dataset, 'csv')}>CSV (.csv)</DropdownItem>
                    </DropdownContent>
                  </DropdownMenu>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Edit dataset"
                    title="Edit dataset"
                    onClick={() => openEditDataset(dataset)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete dataset"
                    title="Delete dataset"
                    onClick={() => setDeletingDataset(dataset)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ['Examples', formatNumber(examples.length)],
                  ['Splits', String(dataset.splits.length)],
                  ['Kind', dataset.kind],
                  ['Created', timeAgo(dataset.createdAt / 1000)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-line bg-surface-2/60 px-3 py-2">
                    <p className="text-[10.5px] font-medium uppercase tracking-wide text-fg-3">{label}</p>
                    <p className="mt-0.5 truncate text-[13px] font-semibold text-fg">{value}</p>
                  </div>
                ))}
              </div>

              {dataset.schema && (
                <details className="mt-3 rounded-lg border border-line bg-surface-2/50 px-3 py-2">
                  <summary className="cursor-pointer text-xs font-medium text-fg-2">JSON Schema</summary>
                  <pre className="mt-2 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] text-fg-2">
                    {prettyJson(dataset.schema)}
                  </pre>
                </details>
              )}

              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
                  <Input
                    value={exampleSearch}
                    onChange={(event) => setExampleSearch(event.target.value)}
                    placeholder="Search examples by input or output"
                    aria-label="Search examples"
                    className="pl-8"
                  />
                </div>
                <Select
                  value={splitFilter}
                  onChange={(event) => setSplitFilter(event.target.value)}
                  aria-label="Filter by split"
                  className="sm:w-[160px]"
                >
                  <option value="all">All splits</option>
                  {dataset.splits.map((split) => (
                    <option key={split} value={split}>
                      {split}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="mt-3">
                {filteredExamples.length ? (
                  <DataTable
                    data={filteredExamples}
                    columns={columns}
                    getRowId={(row) => row.id}
                    onRowClick={(row) => openEditExample(row)}
                    maxHeight="620px"
                    estimateRowHeight={46}
                    ariaLabel={`${dataset.name} examples`}
                    empty="No examples match the current filters."
                  />
                ) : (
                  <EmptyState
                    compact
                    icon={<Database className="h-4.5 w-4.5" />}
                    title={examples.length ? 'No examples match these filters' : 'No examples yet'}
                    description={
                      examples.length
                        ? 'Try a different search term or split.'
                        : 'Add an example by hand, import JSONL or CSV, or save a trace to this dataset from Traces.'
                    }
                    action={
                      examples.length ? (
                        <Button variant="secondary" size="sm" onClick={() => { setExampleSearch(''); setSplitFilter('all'); }}>
                          Clear filters
                        </Button>
                      ) : (
                        <>
                          <Button variant="primary" size="sm" onClick={openAddExample}>
                            <Plus className="h-3.5 w-3.5" /> Add example
                          </Button>
                          <Button variant="secondary" size="sm" onClick={openImport}>
                            <FileUp className="h-3.5 w-3.5" /> Import
                          </Button>
                        </>
                      )
                    }
                  />
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* New / edit dataset dialog */}
      <Dialog open={Boolean(datasetDialog)} onOpenChange={(open) => { if (!open) setDatasetDialog(null); }}>
        {datasetDialog && (
          <DialogContent
            title={datasetDialog.editingId ? 'Edit dataset' : 'New dataset'}
            description="Datasets hold inputs, optional reference outputs, and named splits for evaluation."
            size="lg"
            footer={
              <>
                <Button variant="secondary" onClick={() => setDatasetDialog(null)}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit" form="dataset-form">
                  {datasetDialog.editingId ? 'Save dataset' : 'Create dataset'}
                </Button>
              </>
            }
          >
            <form
              id="dataset-form"
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                void saveDataset();
              }}
            >
              <Field label="Name" htmlFor="dataset-name" required className="sm:col-span-2">
                <Input
                  id="dataset-name"
                  autoFocus
                  value={datasetDialog.draft.name}
                  onChange={(event) =>
                    setDatasetDialog({ ...datasetDialog, draft: { ...datasetDialog.draft, name: event.target.value } })
                  }
                  placeholder="e.g. Support QA golden set"
                />
              </Field>
              <Field label="Description" htmlFor="dataset-description" className="sm:col-span-2">
                <Textarea
                  id="dataset-description"
                  rows={2}
                  value={datasetDialog.draft.description}
                  onChange={(event) =>
                    setDatasetDialog({ ...datasetDialog, draft: { ...datasetDialog.draft, description: event.target.value } })
                  }
                  placeholder="What is this dataset for?"
                />
              </Field>
              <Field label="Kind" htmlFor="dataset-kind" hint="Chat datasets hold messages; kv datasets hold key/value pairs; llm datasets hold prompt/response pairs.">
                <Select
                  id="dataset-kind"
                  value={datasetDialog.draft.kind}
                  onChange={(event) =>
                    setDatasetDialog({
                      ...datasetDialog,
                      draft: { ...datasetDialog.draft, kind: event.target.value as DatasetKind },
                    })
                  }
                  className="w-full"
                >
                  <option value="chat">chat</option>
                  <option value="kv">kv</option>
                  <option value="llm">llm</option>
                </Select>
              </Field>
              <Field label="Splits" htmlFor="dataset-splits" hint="Comma separated. Used to pick train, test, or eval subsets.">
                <Input
                  id="dataset-splits"
                  value={datasetDialog.draft.splits}
                  onChange={(event) =>
                    setDatasetDialog({ ...datasetDialog, draft: { ...datasetDialog.draft, splits: event.target.value } })
                  }
                  placeholder="train, test, eval"
                />
              </Field>
              <Field label="JSON Schema (optional)" htmlFor="dataset-schema" className="sm:col-span-2">
                <CodeEditor
                  language="json"
                  height="130px"
                  value={datasetDialog.draft.schema}
                  onChange={(value) =>
                    setDatasetDialog({ ...datasetDialog, draft: { ...datasetDialog.draft, schema: value } })
                  }
                  placeholder={'{\n  "type": "object",\n  "properties": { "input": { "type": "string" } }\n}'}
                />
              </Field>
            </form>
          </DialogContent>
        )}
      </Dialog>

      {/* Add / edit example dialog */}
      <Dialog open={Boolean(exampleDialog)} onOpenChange={(open) => { if (!open) setExampleDialog(null); }}>
        {exampleDialog && dataset && (
          <DialogContent
            title={exampleDialog.editingId ? 'Edit example' : 'Add example'}
            description={`Dataset: ${dataset.name}`}
            size="lg"
            footer={
              <>
                <Button variant="secondary" onClick={() => setExampleDialog(null)}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit" form="example-form">
                  {exampleDialog.editingId ? 'Save example' : 'Add example'}
                </Button>
              </>
            }
          >
            <form
              id="example-form"
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void saveExample();
              }}
            >
              <Field label="Split" htmlFor="example-split">
                <Select
                  id="example-split"
                  value={exampleDialog.draft.split}
                  onChange={(event) =>
                    setExampleDialog({ ...exampleDialog, draft: { ...exampleDialog.draft, split: event.target.value } })
                  }
                  className="w-full sm:w-[220px]"
                >
                  {[...new Set([...dataset.splits, exampleDialog.draft.split].filter(Boolean))].map((split) => (
                    <option key={split} value={split}>
                      {split}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Inputs (JSON object)" htmlFor="example-inputs" required>
                <CodeEditor
                  language="json"
                  height="140px"
                  value={exampleDialog.draft.inputs}
                  onChange={(value) =>
                    setExampleDialog({ ...exampleDialog, draft: { ...exampleDialog.draft, inputs: value }, error: '' })
                  }
                  placeholder={'{\n  "input": "..."\n}'}
                />
              </Field>
              <Field label="Outputs / reference (optional JSON object)" htmlFor="example-outputs">
                <CodeEditor
                  language="json"
                  height="130px"
                  value={exampleDialog.draft.outputs}
                  onChange={(value) =>
                    setExampleDialog({ ...exampleDialog, draft: { ...exampleDialog.draft, outputs: value }, error: '' })
                  }
                  placeholder={'{\n  "output": "..."\n}'}
                />
              </Field>
              <Field label="Metadata (optional JSON object)" htmlFor="example-metadata">
                <CodeEditor
                  language="json"
                  height="90px"
                  value={exampleDialog.draft.metadata}
                  onChange={(value) =>
                    setExampleDialog({ ...exampleDialog, draft: { ...exampleDialog.draft, metadata: value }, error: '' })
                  }
                  placeholder={'{\n  "source": "manual"\n}'}
                />
              </Field>
              {exampleDialog.error && (
                <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
                  {exampleDialog.error}
                </p>
              )}
            </form>
          </DialogContent>
        )}
      </Dialog>

      {/* Import dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        {dataset && (
          <DialogContent
            title="Import examples"
            description={`Add rows to ${dataset.name}. Rows go into the selected split.`}
            size="lg"
            footer={
              <>
                <Button variant="secondary" onClick={() => setImportOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => void runImport()}>
                  <FileUp className="h-3.5 w-3.5" /> Import
                </Button>
              </>
            }
          >
            <div className="grid gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Format">
                  <div className="flex">
                    {(['jsonl', 'csv', 'json'] as ImportFormat[]).map((format) => (
                      <button
                        key={format}
                        type="button"
                        onClick={() => {
                          setImportFormat(format);
                          setImportError('');
                        }}
                        className={`h-8 border border-line px-3 text-xs font-medium first:rounded-l-lg last:rounded-r-lg ${
                          importFormat === format ? 'bg-accent-soft text-accent' : 'bg-surface text-fg-2 hover:bg-surface-2'
                        }`}
                        aria-pressed={importFormat === format}
                      >
                        {format.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Target split" htmlFor="import-split">
                  <Select
                    id="import-split"
                    value={importSplit}
                    onChange={(event) => setImportSplit(event.target.value)}
                    className="w-[170px]"
                  >
                    {dataset.splits.map((split) => (
                      <option key={split} value={split}>
                        {split}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field
                label="Data"
                htmlFor="import-data"
                hint={
                  importFormat === 'csv'
                    ? 'First row is the header. Columns named inputs/outputs are read as JSON; other columns become input fields.'
                    : 'Each row needs inputs (or input fields). outputs is optional and can hold reference answers.'
                }
              >
                <CodeEditor
                  language="text"
                  height="220px"
                  value={importText}
                  onChange={(value) => {
                    setImportText(value);
                    setImportError('');
                  }}
                  placeholder={importPlaceholder}
                />
              </Field>
              {importError && (
                <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
                  {importError}
                </p>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingDataset)}
        onOpenChange={(open) => { if (!open) setDeletingDataset(null); }}
        title="Delete dataset?"
        description={
          deletingDataset
            ? `“${deletingDataset.name}” and its ${counts.get(deletingDataset.id) ?? 0} example(s) will be removed from this browser. Experiments that reference it are kept.`
            : undefined
        }
        confirmLabel="Delete dataset"
        onConfirm={() => void confirmDeleteDataset()}
      />

      <ConfirmDialog
        open={Boolean(deletingExample)}
        onOpenChange={(open) => { if (!open) setDeletingExample(null); }}
        title="Delete example?"
        description={deletingExample ? truncate(inputPreview(deletingExample), 120) : undefined}
        confirmLabel="Delete example"
        onConfirm={() => void confirmDeleteExample()}
      />

    </div>
  );
}
