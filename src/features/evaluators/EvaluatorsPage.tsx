import { useMemo, useState } from 'react';
import {
  Beaker,
  ClipboardCheck,
  Code,
  Copy,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useRepoList } from '../../api/studio/hooks';
import { codeEvaluate, describeEvaluator, evaluatorTypeLabel } from '../../api/studio/evaluators';
import { evaluatorsRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type {
  CodeEvaluatorConfig,
  EvalResult,
  Evaluator,
  EvaluatorType,
  HeuristicConfig,
  HeuristicRule,
  LLMJudgeConfig,
  PairwiseConfig,
} from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CodeEditor } from '../../components/ui/CodeEditor';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Switch } from '../../components/ui/Checkbox';
import { formatPercent, timeAgo, truncate } from '../../lib/format';
import { uid } from '../../lib/id';

interface EvaluatorDraft {
  name: string;
  description: string;
  type: EvaluatorType;
  prompt: string;
  provider: string;
  model: string;
  scoreType: LLMJudgeConfig['scoreType'];
  scaleMin: string;
  scaleMax: string;
  categories: string;
  code: string;
  rule: HeuristicRule;
  target: 'output' | 'reference_output' | 'input';
  value: string;
  caseSensitive: boolean;
}

interface DialogState {
  editingId: string | null;
  draft: EvaluatorDraft;
  error: string;
}

const TYPE_TONES: Record<EvaluatorType, BadgeTone> = {
  llm: 'accent',
  code: 'info',
  heuristic: 'ok',
  pairwise: 'violet',
};

const DEFAULT_CODE = `// Runs in your browser for every example. Return a score object.\nfunction evaluate({ input, output, referenceOutput, latencyMs, tokens, costUsd }) {\n  const text = String(output || '').trim();\n  const looksLikeJson = (() => {\n    try {\n      JSON.parse(text);\n      return true;\n    } catch {\n      return false;\n    }\n  })();\n  return {\n    value: looksLikeJson ? 1 : 0,\n    passed: looksLikeJson,\n    reasoning: looksLikeJson ? 'Output is valid JSON' : 'Output is not valid JSON',\n  };\n}`;

const NUMERIC_RULES: HeuristicRule[] = ['latency_max', 'tokens_max', 'cost_max'];
const TARGET_RULES: HeuristicRule[] = ['exact_match', 'contains', 'not_contains', 'regex'];

const RULE_LABELS: Record<HeuristicRule, string> = {
  exact_match: 'Exact match',
  contains: 'Contains text',
  not_contains: 'Does not contain text',
  regex: 'Matches regular expression',
  valid_json: 'Valid JSON',
  latency_max: 'Latency at most (ms)',
  tokens_max: 'Tokens at most',
  cost_max: 'Cost at most (USD)',
};

const RULE_HINTS: Record<HeuristicRule, string> = {
  exact_match: 'Passes when the selected target equals the value (trimmed).',
  contains: 'Passes when the target contains the value.',
  not_contains: 'Passes when the target does not contain the value.',
  regex: 'Passes when the JavaScript regular expression matches the target.',
  valid_json: 'Passes when the output parses as JSON (fenced blocks count).',
  latency_max: 'Passes when the run latency is less than or equal to the value.',
  tokens_max: 'Passes when total tokens are less than or equal to the value.',
  cost_max: 'Passes when the run cost is less than or equal to the value.',
};

function emptyDraft(type: EvaluatorType = 'llm'): EvaluatorDraft {
  return {
    name: '',
    description: '',
    type,
    prompt:
      type === 'pairwise'
        ? 'Compare answer A and answer B for the same request. Prefer the answer that is accurate, specific, and concise.\n\nInput: {input}\nAnswer A: {output}\nAnswer B: {candidate_b}\nReference: {reference_output}\n\nRespond with only JSON: {"winner": "A"|"B"|"Tie", "reasoning": "<one sentence>"}'
        : type === 'llm'
          ? 'You are grading an assistant answer.\n\nInput: {input}\nReference answer: {reference_output}\nCandidate answer: {output}\n\nScore the candidate from 1 to 5. Respond with only JSON: {"score": <1-5>, "reasoning": "<one sentence>"}'
          : '',
    provider: 'mock',
    model: '',
    scoreType: 'numeric',
    scaleMin: '1',
    scaleMax: '5',
    categories: 'good, acceptable, poor',
    code: DEFAULT_CODE,
    rule: 'contains',
    target: 'output',
    value: '',
    caseSensitive: true,
  };
}

function draftFromEvaluator(evaluator: Evaluator): EvaluatorDraft {
  const base = emptyDraft(evaluator.type);
  const draft: EvaluatorDraft = {
    ...base,
    name: evaluator.name,
    description: evaluator.description ?? '',
    type: evaluator.type,
  };
  if (evaluator.type === 'llm') {
    const cfg = evaluator.config as LLMJudgeConfig;
    draft.prompt = cfg.prompt ?? '';
    draft.provider = cfg.provider ?? 'mock';
    draft.model = cfg.model ?? '';
    draft.scoreType = cfg.scoreType ?? 'numeric';
    draft.scaleMin = cfg.scaleMin != null ? String(cfg.scaleMin) : '';
    draft.scaleMax = cfg.scaleMax != null ? String(cfg.scaleMax) : '';
    draft.categories = cfg.categories?.join(', ') ?? '';
  } else if (evaluator.type === 'code') {
    draft.code = (evaluator.config as CodeEvaluatorConfig).code ?? '';
  } else if (evaluator.type === 'heuristic') {
    const cfg = evaluator.config as HeuristicConfig;
    draft.rule = cfg.rule;
    draft.target = cfg.target ?? 'output';
    draft.value = cfg.value != null ? String(cfg.value) : '';
    draft.caseSensitive = cfg.caseSensitive ?? true;
  } else if (evaluator.type === 'pairwise') {
    draft.prompt = (evaluator.config as PairwiseConfig).prompt ?? '';
  }
  return draft;
}

function draftToEvaluator(draft: EvaluatorDraft, existing?: Evaluator): Evaluator {
  const name = draft.name.trim();
  if (!name) throw new Error('Name is required.');
  let config: Evaluator['config'];

  if (draft.type === 'llm') {
    if (!draft.prompt.trim()) throw new Error('Judge prompt is required.');
    const cfg: LLMJudgeConfig = {
      prompt: draft.prompt,
      provider: draft.provider || undefined,
      model: draft.model.trim() || undefined,
      scoreType: draft.scoreType,
    };
    if (draft.scoreType === 'numeric') {
      if (draft.scaleMin.trim() !== '') cfg.scaleMin = Number(draft.scaleMin);
      if (draft.scaleMax.trim() !== '') cfg.scaleMax = Number(draft.scaleMax);
      if (cfg.scaleMin !== undefined && Number.isNaN(cfg.scaleMin)) throw new Error('Scale minimum must be a number.');
      if (cfg.scaleMax !== undefined && Number.isNaN(cfg.scaleMax)) throw new Error('Scale maximum must be a number.');
      if (cfg.scaleMin !== undefined && cfg.scaleMax !== undefined && cfg.scaleMax <= cfg.scaleMin) {
        throw new Error('Scale maximum must be greater than the minimum.');
      }
    }
    if (draft.scoreType === 'categorical') {
      const categories = draft.categories.split(',').map((c) => c.trim()).filter(Boolean);
      if (!categories.length) throw new Error('Add at least one category.');
      cfg.categories = categories;
    }
    config = cfg;
  } else if (draft.type === 'code') {
    if (!draft.code.trim()) throw new Error('Evaluator code is required.');
    config = { code: draft.code, language: 'javascript' } satisfies CodeEvaluatorConfig;
  } else if (draft.type === 'heuristic') {
    const cfg: HeuristicConfig = { rule: draft.rule };
    if (TARGET_RULES.includes(draft.rule)) cfg.target = draft.target;
    if (draft.rule === 'exact_match' || draft.rule === 'contains' || draft.rule === 'not_contains' || draft.rule === 'regex') {
      if (!draft.value.trim()) throw new Error('A comparison value is required for this rule.');
      cfg.value = draft.value;
      cfg.caseSensitive = draft.caseSensitive;
    } else if (NUMERIC_RULES.includes(draft.rule)) {
      const num = Number(draft.value);
      if (draft.value.trim() === '' || !Number.isFinite(num) || num < 0) throw new Error('Enter a number of 0 or more for this rule.');
      cfg.value = num;
    }
    config = cfg;
  } else {
    if (!draft.prompt.trim()) throw new Error('Pairwise prompt is required.');
    config = { prompt: draft.prompt } satisfies PairwiseConfig;
  }

  const now = Date.now();
  return {
    id: existing?.id ?? uid('ev'),
    name,
    type: draft.type,
    description: draft.description.trim(),
    config,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

function previewText(evaluator: Evaluator): string {
  if (evaluator.type === 'llm') return truncate((evaluator.config as LLMJudgeConfig).prompt ?? '', 180);
  if (evaluator.type === 'pairwise') return truncate((evaluator.config as PairwiseConfig).prompt ?? '', 180);
  if (evaluator.type === 'code') {
    const code = (evaluator.config as CodeEvaluatorConfig).code ?? '';
    const line = code.split('\n').find((entry) => entry.trim().startsWith('return')) ?? code;
    return truncate(line.trim(), 180);
  }
  return describeEvaluator(evaluator);
}

function scoreText(result: EvalResult): string {
  if (result.error) return 'error';
  if (typeof result.value === 'boolean') return result.value ? 'pass' : 'fail';
  if (typeof result.value === 'number') return Number.isInteger(result.value) ? String(result.value) : result.value.toFixed(2);
  return truncate(result.value, 40);
}

export function EvaluatorsPage() {
  const { items: evaluators, loading } = useRepoList(evaluatorsRepo);
  const [search, setSearch] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [deleting, setDeleting] = useState<Evaluator | null>(null);
  const [testCtx, setTestCtx] = useState({
    input: 'Where is order #58231?',
    output: 'Order #58231 is in transit with DHL and arrives on 2026-12-22.',
    referenceOutput: 'Order #58231 arrives on 2026-12-22.',
  });
  const [testResult, setTestResult] = useState<EvalResult | null>(null);
  const [testRunning, setTestRunning] = useState(false);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return evaluators
      .filter((evaluator) => !term || `${evaluator.name} ${evaluator.description} ${evaluator.type}`.toLowerCase().includes(term))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [evaluators, search]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const evaluator of evaluators) map[evaluator.type] = (map[evaluator.type] ?? 0) + 1;
    return map;
  }, [evaluators]);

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

  function openCreate(type: EvaluatorType = 'llm') {
    setDialog({ editingId: null, draft: emptyDraft(type), error: '' });
    setTestResult(null);
  }

  function openEdit(evaluator: Evaluator) {
    setDialog({ editingId: evaluator.id, draft: draftFromEvaluator(evaluator), error: '' });
    setTestResult(null);
  }

  async function save() {
    if (!dialog) return;
    try {
      const existing = dialog.editingId ? evaluators.find((entry) => entry.id === dialog.editingId) : undefined;
      const evaluator = draftToEvaluator(dialog.draft, existing);
      await evaluatorsRepo.put(evaluator);
      setDialog(null);
      toast(existing ? 'Evaluator updated' : 'Evaluator created', { description: evaluator.name, tone: 'success' });
    } catch (err) {
      setDialog({ ...dialog, error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function duplicate(evaluator: Evaluator) {
    const copy: Evaluator = {
      ...evaluator,
      id: uid('ev'),
      name: `${evaluator.name} (copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await evaluatorsRepo.put(copy);
    toast('Evaluator duplicated', { description: copy.name, tone: 'success' });
  }

  async function confirmDelete() {
    if (!deleting) return;
    await evaluatorsRepo.remove(deleting.id);
    toast('Evaluator deleted', { description: deleting.name });
    setDeleting(null);
  }

  async function runCodeTest() {
    if (!dialog) return;
    setTestRunning(true);
    try {
      const result = await codeEvaluate(dialog.draft.code, {
        input: testCtx.input,
        output: testCtx.output,
        referenceOutput: testCtx.referenceOutput || undefined,
        latencyMs: 1200,
        tokens: 320,
        costUsd: 0.002,
      });
      setTestResult(result);
    } finally {
      setTestRunning(false);
    }
  }

  const draft = dialog?.draft;
  const setDraft = (patch: Partial<EvaluatorDraft>) => {
    if (!dialog) return;
    setDialog({ ...dialog, draft: { ...dialog.draft, ...patch }, error: '' });
  };

  function changeType(type: EvaluatorType) {
    if (!dialog) return;
    const defaults = emptyDraft(type);
    setDialog({
      ...dialog,
      draft: {
        ...dialog.draft,
        type,
        prompt: dialog.draft.prompt.trim() ? dialog.draft.prompt : defaults.prompt,
        code: dialog.draft.code.trim() ? dialog.draft.code : defaults.code,
      },
      error: '',
    });
    setTestResult(null);
  }

  return (
    <div>
      <PageHeader
        title="Evaluators"
        description="Define LLM judges, browser code checks, heuristic rules, and pairwise comparisons. Use them in experiments and Playground runs."
        actions={
          <>
            {!evaluators.length && (
              <Button variant="secondary" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            )}
            <Button variant="primary" onClick={() => openCreate('llm')}>
              <Plus className="h-3.5 w-3.5" /> New evaluator
            </Button>
          </>
        }
      />

      {evaluators.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search evaluators"
              aria-label="Search evaluators"
              className="pl-8"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['llm', 'code', 'heuristic', 'pairwise'] as EvaluatorType[]).map((type) => (
              <Badge key={type} tone={TYPE_TONES[type]}>
                {evaluatorTypeLabel(type)} · {counts[type] ?? 0}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {loading && !evaluators.length ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div key={index} className="skeleton h-44" />
          ))}
        </div>
      ) : !evaluators.length ? (
        <EmptyState
          icon={<ClipboardCheck className="h-5 w-5" />}
          title="No evaluators yet"
          description="Create an evaluator to score experiment outputs. Start from a LLM judge, a heuristic rule, browser code, or a pairwise comparison."
          action={
            <>
              <Button variant="primary" onClick={() => openCreate('llm')}>
                <Plus className="h-3.5 w-3.5" /> New evaluator
              </Button>
              <Button variant="secondary" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> Load starter content
              </Button>
            </>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState compact title="No evaluators match your search" description="Try a different name or type." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((evaluator) => (
            <Card key={evaluator.id} className="flex min-w-0 flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={TYPE_TONES[evaluator.type]}>{evaluatorTypeLabel(evaluator.type)}</Badge>
                    <span className="text-[11px] text-fg-3">Updated {timeAgo(evaluator.updatedAt / 1000)}</span>
                  </div>
                  <h3 className="mt-1.5 truncate text-[13.5px] font-semibold text-fg" title={evaluator.name}>
                    {evaluator.name}
                  </h3>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-fg-3">
                    {evaluator.description || 'No description.'}
                  </p>
                </div>
              </div>
              <p className="mt-3 rounded-lg border border-line bg-surface-2/60 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-fg-2">
                {describeEvaluator(evaluator)}
              </p>
              <p className="mt-2 line-clamp-2 break-words font-mono text-[11px] leading-relaxed text-fg-3">
                {previewText(evaluator)}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-1 pt-3">
                <Button variant="ghost" size="xs" onClick={() => openEdit(evaluator)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                <Button variant="ghost" size="xs" onClick={() => void duplicate(evaluator)}>
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="ml-auto text-bad hover:bg-bad-soft hover:text-bad"
                  onClick={() => setDeleting(evaluator)}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(dialog)} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        {dialog && draft && (
          <DialogContent
            title={dialog.editingId ? 'Edit evaluator' : 'New evaluator'}
            description="Evaluators run per example during experiments and dataset runs."
            size="xl"
            footer={
              <>
                <Button variant="secondary" onClick={() => setDialog(null)}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit" form="evaluator-form">
                  {dialog.editingId ? 'Save evaluator' : 'Create evaluator'}
                </Button>
              </>
            }
          >
            <form
              id="evaluator-form"
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
                <Field label="Name" htmlFor="evaluator-name" required>
                  <Input
                    id="evaluator-name"
                    autoFocus
                    value={draft.name}
                    onChange={(event) => setDraft({ name: event.target.value })}
                    placeholder="e.g. Correctness (LLM judge)"
                  />
                </Field>
                <Field label="Type" htmlFor="evaluator-type">
                  <Select
                    id="evaluator-type"
                    value={draft.type}
                    onChange={(event) => changeType(event.target.value as EvaluatorType)}
                    className="w-full"
                  >
                    <option value="llm">LLM judge</option>
                    <option value="code">Code (JavaScript)</option>
                    <option value="heuristic">Heuristic</option>
                    <option value="pairwise">Pairwise judge</option>
                  </Select>
                </Field>
              </div>
              <Field label="Description" htmlFor="evaluator-description">
                <Input
                  id="evaluator-description"
                  value={draft.description}
                  onChange={(event) => setDraft({ description: event.target.value })}
                  placeholder="What does this evaluator check?"
                />
              </Field>

              {(draft.type === 'llm' || draft.type === 'pairwise') && (
                <>
                  <Field
                    label={draft.type === 'pairwise' ? 'Pairwise judge prompt' : 'Judge prompt'}
                    htmlFor="evaluator-prompt"
                    required
                    hint={
                      draft.type === 'pairwise'
                        ? 'Placeholders: {input}, {output} (answer A), {candidate_b} (answer B), {reference_output}. Ask for JSON with a winner of A, B, or Tie.'
                        : 'Placeholders: {input}, {output}, {reference_output}. Ask for JSON such as {"score": 1-5, "reasoning": "..."}.'
                    }
                  >
                    <CodeEditor
                      language="markdown"
                      height="190px"
                      value={draft.prompt}
                      onChange={(value) => setDraft({ prompt: value })}
                    />
                  </Field>
                  {draft.type === 'llm' && (
                    <>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Provider" htmlFor="evaluator-provider" hint="Judges call ish-server /api/decide.">
                          <Select
                            id="evaluator-provider"
                            value={draft.provider}
                            onChange={(event) => setDraft({ provider: event.target.value })}
                            className="w-full"
                          >
                            <option value="mock">Local mock</option>
                            <option value="openai">OpenAI</option>
                            <option value="anthropic">Anthropic</option>
                            <option value="gemini">Gemini</option>
                          </Select>
                        </Field>
                        <Field label="Model" htmlFor="evaluator-model" hint="Blank uses the provider default.">
                          <Input
                            id="evaluator-model"
                            value={draft.model}
                            onChange={(event) => setDraft({ model: event.target.value })}
                            placeholder="gpt-4o-mini"
                          />
                        </Field>
                        <Field label="Score type" htmlFor="evaluator-score-type">
                          <Select
                            id="evaluator-score-type"
                            value={draft.scoreType}
                            onChange={(event) => setDraft({ scoreType: event.target.value as LLMJudgeConfig['scoreType'] })}
                            className="w-full"
                          >
                            <option value="numeric">Numeric scale</option>
                            <option value="boolean">Pass / fail</option>
                            <option value="categorical">Categories</option>
                          </Select>
                        </Field>
                      </div>
                      {draft.scoreType === 'numeric' && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Scale minimum" htmlFor="evaluator-scale-min">
                            <Input
                              id="evaluator-scale-min"
                              type="number"
                              step="any"
                              value={draft.scaleMin}
                              onChange={(event) => setDraft({ scaleMin: event.target.value })}
                              placeholder="1"
                            />
                          </Field>
                          <Field label="Scale maximum" htmlFor="evaluator-scale-max">
                            <Input
                              id="evaluator-scale-max"
                              type="number"
                              step="any"
                              value={draft.scaleMax}
                              onChange={(event) => setDraft({ scaleMax: event.target.value })}
                              placeholder="5"
                            />
                          </Field>
                        </div>
                      )}
                      {draft.scoreType === 'categorical' && (
                        <Field
                          label="Categories (best first)"
                          htmlFor="evaluator-categories"
                          hint="Comma separated. The first category counts as a pass."
                        >
                          <Input
                            id="evaluator-categories"
                            value={draft.categories}
                            onChange={(event) => setDraft({ categories: event.target.value })}
                            placeholder="good, acceptable, poor"
                          />
                        </Field>
                      )}
                    </>
                  )}
                </>
              )}

              {draft.type === 'heuristic' && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Rule" htmlFor="evaluator-rule">
                      <Select
                        id="evaluator-rule"
                        value={draft.rule}
                        onChange={(event) => setDraft({ rule: event.target.value as HeuristicRule })}
                        className="w-full"
                      >
                        {(Object.keys(RULE_LABELS) as HeuristicRule[]).map((rule) => (
                          <option key={rule} value={rule}>
                            {RULE_LABELS[rule]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {TARGET_RULES.includes(draft.rule) && (
                      <Field label="Compare against" htmlFor="evaluator-target">
                        <Select
                          id="evaluator-target"
                          value={draft.target}
                          onChange={(event) => setDraft({ target: event.target.value as EvaluatorDraft['target'] })}
                          className="w-full"
                        >
                          <option value="output">Model output</option>
                          <option value="reference_output">Reference output</option>
                          <option value="input">Input</option>
                        </Select>
                      </Field>
                    )}
                  </div>
                  {draft.rule !== 'valid_json' && (
                    <Field
                      label={draft.rule === 'regex' ? 'Regular expression' : NUMERIC_RULES.includes(draft.rule) ? 'Threshold' : 'Value'}
                      htmlFor="evaluator-value"
                      required
                      hint={RULE_HINTS[draft.rule]}
                    >
                      <Input
                        id="evaluator-value"
                        type={NUMERIC_RULES.includes(draft.rule) ? 'number' : 'text'}
                        min={NUMERIC_RULES.includes(draft.rule) ? 0 : undefined}
                        step={draft.rule === 'cost_max' ? '0.0001' : undefined}
                        value={draft.value}
                        onChange={(event) => setDraft({ value: event.target.value })}
                        placeholder={draft.rule === 'regex' ? 'refund|replacement' : NUMERIC_RULES.includes(draft.rule) ? '4000' : 'expected text'}
                      />
                    </Field>
                  )}
                  {TARGET_RULES.includes(draft.rule) && (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2/50 px-3 py-2">
                      <div>
                        <p className="text-xs font-medium text-fg-2">Case sensitive</p>
                        <p className="text-[11px] text-fg-3">Turn off to ignore upper and lower case.</p>
                      </div>
                      <Switch
                        checked={draft.caseSensitive}
                        onCheckedChange={(checked) => setDraft({ caseSensitive: checked })}
                        aria-label="Case sensitive"
                      />
                    </div>
                  )}
                  {draft.rule === 'valid_json' && <p className="text-xs text-fg-3">{RULE_HINTS.valid_json}</p>}
                </>
              )}

              {draft.type === 'code' && (
                <>
                  <Field
                    label="Evaluator code (JavaScript)"
                    htmlFor="evaluator-code"
                    required
                    hint="Define a function evaluate({ input, output, referenceOutput, latencyMs, tokens, costUsd }) and return { value, passed?, reasoning? }. Runs in this browser tab only."
                  >
                    <CodeEditor
                      language="javascript"
                      height="240px"
                      value={draft.code}
                      onChange={(value) => {
                        setDraft({ code: value });
                        setTestResult(null);
                      }}
                    />
                  </Field>
                  <div className="rounded-xl border border-line bg-surface-2/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
                        <Beaker className="h-3.5 w-3.5" /> Test runner
                      </p>
                      <Button variant="secondary" size="sm" onClick={() => void runCodeTest()} disabled={testRunning || !draft.code.trim()}>
                        <Play className="h-3.5 w-3.5" /> {testRunning ? 'Running…' : 'Run test'}
                      </Button>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <Field label="Sample input" htmlFor="test-input">
                        <Textarea
                          id="test-input"
                          rows={2}
                          value={testCtx.input}
                          onChange={(event) => setTestCtx({ ...testCtx, input: event.target.value })}
                        />
                      </Field>
                      <Field label="Sample output" htmlFor="test-output">
                        <Textarea
                          id="test-output"
                          rows={2}
                          value={testCtx.output}
                          onChange={(event) => setTestCtx({ ...testCtx, output: event.target.value })}
                        />
                      </Field>
                      <Field label="Reference output" htmlFor="test-reference">
                        <Textarea
                          id="test-reference"
                          rows={2}
                          value={testCtx.referenceOutput}
                          onChange={(event) => setTestCtx({ ...testCtx, referenceOutput: event.target.value })}
                        />
                      </Field>
                    </div>
                    {testResult && (
                      <div className="mt-3 rounded-lg border border-line bg-surface p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {testResult.error ? (
                            <Badge tone="bad">Error</Badge>
                          ) : testResult.numeric >= 0.5 ? (
                            <Badge tone="ok">Pass</Badge>
                          ) : (
                            <Badge tone="bad">Fail</Badge>
                          )}
                          <Badge tone="neutral">value: {scoreText(testResult)}</Badge>
                          <Badge tone="accent">score: {formatPercent(testResult.numeric)}</Badge>
                        </div>
                        {testResult.error && <p className="mt-2 text-xs text-bad">{testResult.error}</p>}
                        {testResult.reasoning && <p className="mt-2 text-xs text-fg-2">{testResult.reasoning}</p>}
                      </div>
                    )}
                  </div>
                </>
              )}

              {dialog.error && (
                <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
                  {dialog.error}
                </p>
              )}
              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-fg-3">
                <Code className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                LLM and pairwise judges call ish-server&apos;s /api/decide endpoint. Code evaluators run locally in this tab.
              </p>
            </form>
          </DialogContent>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => { if (!open) setDeleting(null); }}
        title="Delete evaluator?"
        description={deleting ? `“${deleting.name}” will be removed. Existing experiment results keep their recorded scores.` : undefined}
        confirmLabel="Delete evaluator"
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
