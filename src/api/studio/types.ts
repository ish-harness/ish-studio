/**
 * Studio-local domain types. These entities live in IndexedDB (with a
 * localStorage fallback) and are layered on top of ish-server primitives.
 */

export interface FilterChip {
  key: string;
  op: '=' | '>' | '<' | '>=' | '<=' | 'contains';
  value: string;
}

/* ------------------------------- Datasets ------------------------------- */

export type DatasetKind = 'chat' | 'kv' | 'llm';

export interface Dataset {
  id: string;
  name: string;
  description: string;
  kind: DatasetKind;
  schema?: string;
  splits: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Example {
  id: string;
  datasetId: string;
  split: string;
  inputs: Record<string, unknown>;
  outputs?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  createdAt: number;
}

/* -------------------------------- Prompts ------------------------------- */

export type PromptType = 'chat' | 'completion';

export type PromptRole = 'system' | 'user' | 'assistant' | 'tool' | 'placeholder';

export interface PromptMessage {
  role: PromptRole;
  content: string;
  name?: string;
}

export interface Prompt {
  id: string;
  name: string;
  description: string;
  type: PromptType;
  messages: PromptMessage[];
  template: string;
  variables: string[];
  tags: string[];
  productionCommitId?: string | null;
  stagingCommitId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PromptCommit {
  id: string;
  promptId: string;
  version: number;
  type: PromptType;
  messages: PromptMessage[];
  template: string;
  variables: string[];
  tags: string[];
  message: string;
  author: string;
  createdAt: number;
}

/* ------------------------------ Evaluators ------------------------------ */

export type EvaluatorType = 'llm' | 'code' | 'heuristic' | 'pairwise';

export interface LLMJudgeConfig {
  prompt: string;
  model?: string;
  provider?: string;
  scoreType: 'numeric' | 'boolean' | 'categorical';
  scaleMin?: number;
  scaleMax?: number;
  categories?: string[];
}

export interface CodeEvaluatorConfig {
  code: string;
  language: 'javascript';
}

export type HeuristicRule =
  | 'exact_match'
  | 'contains'
  | 'not_contains'
  | 'regex'
  | 'valid_json'
  | 'latency_max'
  | 'tokens_max'
  | 'cost_max';

export interface HeuristicConfig {
  rule: HeuristicRule;
  target?: 'output' | 'reference_output' | 'input';
  value?: string | number;
  caseSensitive?: boolean;
}

export interface PairwiseConfig {
  prompt: string;
}

export type EvaluatorConfig = LLMJudgeConfig | CodeEvaluatorConfig | HeuristicConfig | PairwiseConfig;

export interface Evaluator {
  id: string;
  name: string;
  type: EvaluatorType;
  description: string;
  config: EvaluatorConfig;
  createdAt: number;
  updatedAt: number;
}

export interface EvalContext {
  input: string;
  output: string;
  referenceOutput?: string;
  latencyMs?: number;
  tokens?: number;
  costUsd?: number;
}

export interface EvalResult {
  value: number | boolean | string;
  /** Normalized score in [0, 1] used for comparisons and aggregates. */
  numeric: number;
  passed?: boolean;
  reasoning?: string;
  error?: string;
  raw?: unknown;
}

export interface EvalRunOptions {
  provider?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

/* ------------------------------ Experiments ----------------------------- */

export interface ExperimentVariant {
  id: string;
  name: string;
  provider: string;
  model: string;
  temperature?: number;
  promptId?: string | null;
  promptCommitId?: string | null;
  promptCommitVersion?: number;
  promptContent?: string;
  systemPrompt?: string;
}

export interface ExperimentOutput {
  output: string;
  latencyMs?: number;
  tokens?: number;
  costUsd?: number;
  error?: string;
}

export interface ExperimentExampleResult {
  exampleId: string;
  input: string;
  referenceOutput?: string;
  outputs: Record<string, ExperimentOutput>;
  scores: Record<string, Record<string, EvalResult>>;
}

export interface Experiment {
  id: string;
  name: string;
  description?: string;
  datasetId: string;
  split: string;
  variants: ExperimentVariant[];
  evaluatorIds: string[];
  status: 'pending' | 'running' | 'completed' | 'failed';
  createdAt: number;
  completedAt?: number;
  source: 'studio' | 'ish-eval';
  runId?: string;
  results: ExperimentExampleResult[];
  error?: string;
}

/* --------------------------- Annotation queues -------------------------- */

export interface RubricField {
  id: string;
  name: string;
  type: 'numeric' | 'categorical' | 'boolean' | 'text';
  description?: string;
  min?: number;
  max?: number;
  options?: string[];
  required?: boolean;
}

export interface AnnotationQueue {
  id: string;
  name: string;
  description: string;
  mode: 'single' | 'thread' | 'pairwise';
  blind?: boolean;
  rubric: RubricField[];
  createdAt: number;
}

export interface QueueItem {
  id: string;
  queueId: string;
  traceId: string;
  status: 'pending' | 'completed' | 'skipped';
  addedAt: number;
  completedAt?: number;
  scores: Record<string, number | boolean | string>;
  notes?: string;
  correction?: string;
  outputs?: { a: string; b: string } | null;
  winner?: 'a' | 'b' | 'tie' | null;
  savedToDataset?: boolean;
}

/* ------------------------------- Dashboards ----------------------------- */

export type DashboardTemplate =
  | 'error_rate'
  | 'latency_by_model'
  | 'token_spend'
  | 'feedback_trends'
  | 'trace_volume'
  | 'cost_by_agent'
  | 'latency_quantiles'
  | 'custom';

export interface DashboardWidget {
  id: string;
  title: string;
  template: DashboardTemplate;
  metric: 'count' | 'sum' | 'avg' | 'p50' | 'p95';
  filters: FilterChip[];
  groupBy?: 'model' | 'agent' | 'status' | '';
  span: 1 | 2 | 3 | 4;
}

export interface Dashboard {
  id: string;
  name: string;
  description: string;
  widgets: DashboardWidget[];
  createdAt: number;
  updatedAt: number;
}

/* -------------------------------- Alerts -------------------------------- */

export type AlertMetric = 'error_rate' | 'p95_latency_ms' | 'total_cost_usd' | 'avg_feedback';

export interface AlertRule {
  id: string;
  name: string;
  metric: AlertMetric;
  comparator: '>' | '<' | '>=' | '<=';
  threshold: number;
  window: '1h' | '24h' | '7d';
  channels: { webhookUrl?: string; slackWebhookUrl?: string };
  enabled: boolean;
  createdAt: number;
  lastTriggeredAt?: number;
  lastValue?: number;
}

/* ------------------------------ Automations ----------------------------- */

export interface AutomationAction {
  type: 'add_to_queue' | 'add_to_dataset' | 'run_evaluator' | 'webhook';
  queueId?: string;
  datasetId?: string;
  evaluatorId?: string;
  webhookUrl?: string;
}

export interface AutomationExecution {
  id: string;
  at: number;
  traceIds: string[];
  status: 'success' | 'skipped' | 'failed';
  message?: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  description?: string;
  target: 'traces' | 'runs' | 'threads';
  filters: FilterChip[];
  samplingRate: number;
  action: AutomationAction;
  enabled: boolean;
  createdAt: number;
  executions: AutomationExecution[];
}

/* -------------------------------- Insights ------------------------------ */

export interface InsightCluster {
  id: string;
  title: string;
  description: string;
  count: number;
  share: number;
  failureRate: number;
  exampleTraceIds: string[];
  subcategories: { title: string; count: number }[];
}

export interface InsightReport {
  id: string;
  name: string;
  createdAt: number;
  range: '24h' | '7d' | '30d' | 'all';
  agent?: string;
  totalTraces: number;
  clusters: InsightCluster[];
  summary?: string;
  model?: string;
}

/* ----------------------------- Model configs ---------------------------- */

export interface ModelConfig {
  id: string;
  name: string;
  provider: 'mock' | 'openai' | 'anthropic' | 'gemini' | 'custom';
  model: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  notes?: string;
  createdAt: number;
}

/* ------------------------------ Saved views ----------------------------- */

export interface SavedView {
  id: string;
  name: string;
  viewMode: 'threads' | 'traces' | 'runs';
  query: string;
  createdAt: number;
}

/* ------------------------------- Settings ------------------------------- */

export interface Setting {
  id: string;
  value: unknown;
}

export interface StudioExport {
  format: 'ish-studio-export';
  version: 1;
  exportedAt: string;
  stores: Record<string, unknown[]>;
}
