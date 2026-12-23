/**
 * Types for the ish-server 0.2.0 HTTP API.
 * Server timestamps are Unix seconds (may be fractional). Studio-local timestamps
 * (IndexedDB entities) are milliseconds unless the field says otherwise.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface StatusResponse {
  status?: string;
  version?: string;
  storage?: string;
  [key: string]: unknown;
}

export interface Score {
  score_id?: string;
  id?: string;
  name: string;
  value: number | boolean | string;
  comment?: string | null;
  created_at?: number;
  source?: string;
}

export interface UsageInfo {
  prompt_tokens?: number;
  completion_tokens?: number;
  cached_prompt_tokens?: number;
  cache_read_input_tokens?: number;
  reasoning_tokens?: number;
  total_tokens?: number;
  cost_usd?: number;
  estimated_cost_usd?: number;
}

export interface SpanNode {
  span_id?: string;
  parent_span_id?: string | null;
  name?: string;
  entity_type?: string;
  run_type?: string;
  status?: string;
  start_offset_ms?: number;
  duration_ms?: number;
  tokens?: number;
  cost_usd?: number;
  input?: unknown;
  output?: unknown;
  output_parsed?: Record<string, unknown> | null;
  output_json?: Record<string, unknown> | null;
  error?: string | null;
  model?: string | null;
  children?: SpanNode[];
}

export interface ChatMessage {
  role: string;
  content?: string | null;
  tool_calls?: unknown;
  tool_call_id?: string;
  name?: string;
  created_at?: number;
  trace_id?: string;
}

export interface TraceSummary {
  trace_id: string;
  agent_name?: string | null;
  name?: string;
  status?: string;
  start_time?: number;
  end_time?: number | null;
  duration_ms?: number;
  latency_ms?: number;
  ttft_ms?: number | null;
  total_tokens?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  cost_usd?: number;
  span_count?: number;
  input_prompt?: string | null;
  output_preview?: string | null;
  final_output?: string | null;
  model?: string | null;
  tags?: string[] | null;
  scores?: Score[] | null;
  feedback?: Record<string, number | boolean | string> | null;
  session_id?: string | null;
}

export interface TraceDetail extends TraceSummary {
  spans?: SpanNode[] | null;
  span_tree?: SpanNode[] | null;
  session_messages?: ChatMessage[] | null;
  checkpoint?: unknown;
  metadata?: Record<string, unknown> | null;
  extra?: Record<string, unknown> | null;
  scores?: Score[] | null;
}

export interface TraceListResponse {
  traces: TraceSummary[];
  total_count: number;
  agents?: string[];
  next_cursor?: string | null;
}

export interface TraceListQuery {
  limit?: number;
  offset?: number;
  cursor?: string;
  search?: string;
  status?: string;
  agent_name?: string;
  min_duration_ms?: number | string;
  min_tokens?: number | string;
  start_after?: number | string;
  start_before?: number | string;
  sort?: string;
  [key: string]: string | number | boolean | undefined;
}

export interface AnalyticsModelRow {
  model: string;
  tokens?: number;
  cost_usd?: number;
  traces?: number;
}

export interface AnalyticsAgentRow {
  agent_name: string;
  traces?: number;
  passed?: number;
  failed?: number;
  mean_latency_ms?: number;
  tokens?: number;
  cost_usd?: number;
}

export interface AnalyticsVolumeBucket {
  bucket_start: number;
  traces?: number;
  tokens?: number;
}

export interface AnalyticsResponse {
  total_traces?: number;
  failed_traces?: number;
  error_rate?: number;
  tokens_processed?: number;
  total_tokens?: number;
  total_cost_usd?: number;
  prompt_cache_hit_ratio?: number | null;
  models?: AnalyticsModelRow[];
  agents?: AnalyticsAgentRow[];
  volume?: AnalyticsVolumeBucket[];
  latency?: { p50_ms?: number; p95_ms?: number; p99_ms?: number; mean_ms?: number };
  [key: string]: unknown;
}

export interface SessionSummary {
  session_id: string;
  message_count?: number;
  updated_at?: number;
  created_at?: number;
  title?: string;
  [key: string]: unknown;
}

export interface SessionDetail {
  session_id?: string;
  messages?: ChatMessage[];
  traces?: TraceSummary[];
  [key: string]: unknown;
}

export interface ChatRequest {
  message: string;
  system_prompt?: string;
  provider?: string;
  model?: string;
  api_key?: string;
  base_url?: string;
  skill_id?: string;
  workspace_tools?: boolean;
  attach_blackboard?: boolean;
  temperature?: number;
  max_turns?: number;
  max_tokens?: number;
  max_cost_usd?: number;
  session_id?: string;
}

export interface ChatDone {
  trace_id?: string;
  session_id?: string;
  content?: string;
  usage?: UsageInfo;
  [key: string]: unknown;
}

export interface DecideRequest {
  provider?: string;
  model?: string;
  prompt?: string;
  messages?: { role: string; content: string }[];
  system_prompt?: string;
  temperature?: number;
  max_tokens?: number;
  api_key?: string;
  base_url?: string;
  response_format?: 'text' | 'json';
}

export interface EvaluationRunSummary {
  run_id: string;
  passed?: number;
  failed?: number;
  total?: number;
  created_at?: number;
  dataset?: string;
  [key: string]: unknown;
}

export interface EvaluationRunDetail extends EvaluationRunSummary {
  artifact?: string | Record<string, unknown>;
  input_sha256?: string;
  report_sha256?: string;
  [key: string]: unknown;
}

export interface EvaluationAgentMetric {
  agent_name: string;
  traces?: number;
  mean_latency_ms?: number;
  p50_latency_ms?: number;
  p95_latency_ms?: number;
  mean_tokens?: number;
  mean_cost_usd?: number;
  [key: string]: unknown;
}

export interface EvaluationsResponse {
  runs: EvaluationRunSummary[];
  agent_metrics?: EvaluationAgentMetric[];
}

export interface WorkflowStep {
  snapshot_id?: string;
  workflow_id: string;
  step_key?: string;
  step_name?: string;
  status?: string;
  duration_ms?: number;
  attempt?: number;
  memoized_replay_hit?: boolean;
  created_at?: number;
  input?: unknown;
  output?: unknown;
  error?: string | null;
  [key: string]: unknown;
}

export interface WorkflowClaim {
  step_name?: string;
  step_key?: string;
  status?: string;
  attempt?: number;
  [key: string]: unknown;
}

export interface WorkflowDetail {
  workflow_id?: string;
  steps?: WorkflowStep[];
  claims?: WorkflowClaim[];
  [key: string]: unknown;
}

export interface CheckpointItem {
  run_id: string;
  status?: string;
  revision?: number;
  sequence?: number;
  state_sha256?: string;
  state?: unknown;
  [key: string]: unknown;
}

export interface SideEffectIntent {
  intent_id: string;
  tool_name?: string;
  step_id?: string;
  status?: string;
  capability_tier?: string;
  idempotency_key?: string;
  arguments?: unknown;
  created_at?: number;
  [key: string]: unknown;
}

export interface ApprovalRequest {
  snapshot_id: string;
  status?: string;
  revision?: number;
  payload?: {
    tool_name?: string;
    tool?: string;
    arguments?: unknown;
    tool_arguments?: unknown;
    [key: string]: unknown;
  } | null;
  updated_at?: number;
  created_at?: number;
  [key: string]: unknown;
}

export interface BlackboardEntry {
  key: string;
  value: unknown;
  revision: number;
  author?: string | null;
  timestamp?: number;
  [key: string]: unknown;
}

export interface Skill {
  id: string;
  name: string;
  description?: string | null;
  prompt?: string | null;
  created_at?: number;
  updated_at?: number;
  [key: string]: unknown;
}

export interface SkillRevision {
  revision_id: string;
  version?: number | string;
  name?: string;
  description?: string | null;
  prompt?: string | null;
  created_at?: number;
  [key: string]: unknown;
}

export interface ApiKeyRecord {
  key_hash_prefix: string;
  name?: string;
  tenant?: string;
  role?: string;
  created_at?: number;
  revoked_at?: number | null;
  last_used_at?: number | null;
  [key: string]: unknown;
}

export interface IssuedKeyResponse {
  key: string;
  [key: string]: unknown;
}

export interface AuditEntry {
  id?: string;
  seq?: number;
  timestamp?: number;
  created_at?: number;
  actor?: string;
  action?: string;
  resource?: string;
  detail?: unknown;
  prev_hash?: string;
  hash?: string;
  [key: string]: unknown;
}

export interface TenantQuota {
  tenant: string;
  max_traces?: number;
  max_tokens?: number;
  max_cost_usd?: number;
  max_requests_per_minute?: number;
  used_traces?: number;
  used_tokens?: number;
  used_cost_usd?: number;
  [key: string]: unknown;
}

export interface MaskPattern {
  name?: string;
  pattern: string;
  replacement?: string;
}

export interface MaskMatch {
  name?: string;
  pattern?: string;
  match: string;
  start?: number;
  end?: number;
}

export interface MaskTestResponse {
  masked: string;
  matches: MaskMatch[];
  [key: string]: unknown;
}

export interface EvaluationsListResponse {
  runs: EvaluationRunSummary[];
  agent_metrics: EvaluationAgentMetric[];
}
