#!/usr/bin/env node
/**
 * Local mock of the ish-server 0.2.0 HTTP API for Studio development, tests,
 * and screenshots. It is NOT part of the production app and is never shipped.
 *
 *   node tools/mock-server.mjs            # listens on 127.0.0.1:8080
 *   MOCK_PORT=9090 node tools/mock-server.mjs
 *
 * Accepts any non-empty X-Ish-Key.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.MOCK_PORT || 8080);
const NOW = Date.now() / 1000;
const HOUR = 3600;
const DAY = 86400;

/* ------------------------------- utilities ------------------------------ */

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = mulberry32(20261223);
const rr = (a, b) => a + R() * (b - a);
const ri = (a, b) => Math.floor(rr(a, b + 1));
const pick = (arr) => arr[Math.floor(R() * arr.length)];
const uid = () => crypto.randomUUID();
const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function weightedPick(entries) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = R() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

/* ------------------------------- seed data ------------------------------ */

const AGENTS = [
  {
    name: 'support-agent',
    model: 'gpt-4o',
    rateIn: 2.5,
    rateOut: 10,
    system: 'You are a calm, precise support agent. Resolve the customer issue in three sentences or fewer.',
    tools: ['lookup_order', 'search_kb', 'send_email'],
    scenarios: [
      { tag: 'returns', input: 'My order #58231 arrived with a cracked screen. Can I get a replacement?', output: "I'm sorry your laptop arrived with a cracked screen. Order #58231 is within its 30-day replacement window, so I've started a replacement request. You'll get a confirmation email with the return label within one business day." },
      { tag: 'billing', input: 'I was charged twice for my November invoice. Can you refund the duplicate?', output: "I can see two charges of $19.00 on 2026-11-05 for your Plus plan. I've forwarded the duplicate charge to our billing team and you'll receive a refund confirmation within 3 business days." },
      { tag: 'shipping', input: 'Where is my package? It was due yesterday.', output: "Your order #58310 is in transit with DHL and the current estimate is 2026-12-22. I've added a delivery note for the carrier and you'll get a tracking update by email as soon as the parcel moves." },
      { tag: 'warranty', input: 'The grinder stopped working after two weeks. What are my options?', output: "I'm sorry the espresso grinder from order #57790 stopped working. It's covered by the 24-month warranty, so I've opened a warranty claim for you. Our warranty team will reply within two business days with the next step." },
      { tag: 'exchange', input: 'Can I swap these shoes for a size 9?', output: "Yes, the running shoes from order #58220 can be exchanged for a size 9 within the 30-day window. Size 9 is in stock, so I've started the exchange. Please use the prepaid label from your email to send the size 8 back." },
      { tag: 'returns', input: "I want to return the jacket from order #58104. It's too small.", output: "You can return the size M Trail jacket from order #58104 within the 30-day window. I've opened the return and you'll receive the prepaid label by email. The refund goes back to your original payment method after the item is scanned." },
      { tag: 'billing', input: 'Why was I charged $19 today?', output: "The $19 charge on 2026-12-05 is the monthly renewal for your Plus plan. Your next renewal is on 2027-01-05. You can view the receipt and manage the plan from Account → Billing." },
    ],
  },
  {
    name: 'research-agent',
    model: 'claude-3-7-sonnet-latest',
    rateIn: 3,
    rateOut: 15,
    system: 'You are a careful research assistant. Cite concrete considerations and call out risks.',
    tools: ['web_search', 'fetch_page', 'notes_write'],
    scenarios: [
      { tag: 'research', input: 'Summarize the newest guidance on durable agent workflows.', output: "Recent guidance converges on three ideas:\n\n- Persist each step as a checkpoint before moving on.\n- Make side effects idempotent and reconcile uncertain ones.\n- Replay memoized results instead of repeating calls.\n\nRisk: resumability is only reliable when step inputs are logged with the state hash." },
      { tag: 'research', input: 'Compare event sourcing with a simple step journal for agent runtimes.', output: "A step journal records each step's result and replay marker; it is simple to audit. Event sourcing adds full history and projections but costs more to operate. For most agent runtimes the journal plus periodic checkpoints is enough." },
      { tag: 'research', input: 'Find three reliable sources about span conventions for LLM calls.', output: "Three useful reference areas: the OpenTelemetry semantic conventions for GenAI spans, the OpenTelemetry collector documentation, and vendor trace export guides. Check span naming, token usage attributes, and parent-child links." },
      { tag: 'pricing', input: 'What changed in the last quarter for prompt caching pricing?', output: "Prompt caching now discounts repeated input tokens on several providers. Savings depend on the cache hit ratio, so track cached prompt tokens separately from fresh input tokens." },
      { tag: 'research', input: 'Draft a short brief on evaluation-driven development.', output: "Evaluation-driven development starts with a small golden set and a clear grader. Change one variable at a time, compare against a baseline, and keep human review in the loop for subjective quality." },
    ],
  },
  {
    name: 'code-review-agent',
    model: 'gpt-4o-mini',
    rateIn: 0.15,
    rateOut: 0.6,
    system: 'You are a senior reviewer. Point out concrete bugs and missing tests.',
    tools: ['read_file', 'search_code', 'run_checks'],
    scenarios: [
      { tag: 'concurrency', input: 'Review the latest diff for race conditions in the token refresh path.', output: "The refresh path can issue two concurrent refreshes when the token expires. Guard it with a single-flight promise per session and reject stale responses by comparing token versions." },
      { tag: 'performance', input: 'Why is this dashboard query slow on large tables?', output: "The query filters on a non-indexed column and sorts after aggregation. Add an index on the filter column and pre-aggregate the counts before joining." },
      { tag: 'testing', input: 'Suggest tests for the new billing module.', output: "Add tests for proration at month boundaries, duplicate charge detection, refund idempotency, and currency rounding. Include one property test that total charges equal the sum of line items." },
      { tag: 'review', input: 'What are the risks of this migration script?', output: "The script rewrites rows in place without a backup step. Risk: a partial failure leaves mixed schemas. Run it in a transaction with a dry-run mode and verify row counts before commit." },
      { tag: 'caching', input: 'Review the caching layer for stale data bugs.', output: "The cache key omits the tenant id, so results can leak across tenants. Include the tenant and filter parameters in the key, and add a short TTL for mutable resources." },
    ],
  },
  {
    name: 'data-analyst',
    model: 'gemini-2.5-pro',
    rateIn: 1.25,
    rateOut: 10,
    system: 'You write read-only SQLite queries and explain them in one sentence.',
    tools: ['sql_query', 'schema_lookup'],
    scenarios: [
      { tag: 'sql', input: 'How many orders were delivered late last week?', output: "Late deliveries are orders delivered after the promised date:\n```sql\nSELECT COUNT(*) AS late_orders FROM orders WHERE delivered_at > promised_at AND delivered_at >= date('now', '-10 days');\n```\nReview the 10-day window to cover last week." },
      { tag: 'sql', input: 'Show the top 5 SKUs by units sold.', output: "```sql\nSELECT sku, SUM(quantity) AS units_sold FROM order_items GROUP BY sku ORDER BY units_sold DESC LIMIT 5;\n```\nThis aggregates quantity per SKU over all time." },
      { tag: 'sql', input: 'What share of orders were cancelled in November?', output: "```sql\nSELECT ROUND(AVG(CASE WHEN status = 'cancelled' THEN 1.0 ELSE 0.0 END), 3) AS cancelled_share FROM orders WHERE strftime('%Y-%m', created_at) = '2025-11';\n```\nThe result is the fraction of November orders that were cancelled." },
      { tag: 'sql', input: 'Which customers placed more than one order?', output: "```sql\nSELECT customer_email, COUNT(*) AS orders FROM orders GROUP BY customer_email HAVING COUNT(*) > 1 ORDER BY orders DESC;\n```\nUse this list for repeat-purchase analysis." },
      { tag: 'sql', input: 'What is the average order value by month?', output: "```sql\nSELECT strftime('%Y-%m', created_at) AS month, ROUND(AVG(total_cents) / 100.0, 2) AS avg_order_value FROM orders GROUP BY month ORDER BY month;\n```\nAmounts are converted from cents to currency units." },
    ],
  },
  {
    name: 'triage-agent',
    model: 'gpt-4o-mini',
    rateIn: 0.15,
    rateOut: 0.6,
    system: 'Classify the ticket and return compact JSON.',
    tools: ['search_kb'],
    scenarios: [
      { tag: 'classification', input: 'I was charged twice for my November invoice. Please refund the duplicate.', output: '{"category":"billing","priority":"high","summary":"Duplicate charge on November invoice"}' },
      { tag: 'classification', input: 'My login code never arrives and I am locked out of the dashboard.', output: '{"category":"account","priority":"urgent","summary":"Locked out; one-time code not delivered"}' },
      { tag: 'classification', input: 'The mobile app crashes every time I open the reports tab.', output: '{"category":"technical","priority":"normal","summary":"Reports tab crashes the mobile app"}' },
      { tag: 'classification', input: 'Can I change my delivery address before the parcel ships?', output: '{"category":"shipping","priority":"normal","summary":"Delivery address change before shipment"}' },
    ],
  },
];

const ENVIRONMENTS = [
  ['production', 0.84],
  ['staging', 0.11],
  ['dev', 0.05],
];

const traces = [];
const traceDetails = new Map();
const sessions = new Map();

function makeScore(trace, name, value, source) {
  return {
    score_id: uid(),
    name,
    value,
    comment: value < 0.5 ? 'Missed the required next step or fact.' : value >= 0.9 ? 'Grounded and complete.' : undefined,
    source,
    created_at: round((trace.end_time ?? NOW) + rr(60, 5400), 0),
  };
}

function buildTraceRecord(index) {
  const agent = weightedPick([
    [AGENTS[0], 0.32],
    [AGENTS[1], 0.2],
    [AGENTS[2], 0.2],
    [AGENTS[3], 0.17],
    [AGENTS[4], 0.11],
  ]);
  const scenario = pick(agent.scenarios);
  const ageSeconds = Math.pow(R(), 1.35) * 8 * DAY + index * 20;
  const start = Math.max(NOW - 8 * DAY, NOW - ageSeconds);
  const failure = R() < 0.125;
  const slow = !failure && R() < 0.09;
  const heavy = !failure && R() < 0.1;
  const durationMs = failure ? rr(400, 3200) : slow ? rr(6600, 22000) : rr(700, 5400);
  const end = start + durationMs / 1000;
  const env = weightedPick(ENVIRONMENTS);
  const promptTokens = Math.round(ri(220, 2800) * (heavy ? 5 : 1));
  const completionTokens = Math.round(ri(70, 720) * (heavy ? 5 : 1));
  const cached = R() < 0.55 ? Math.floor(promptTokens * rr(0.12, 0.72)) : 0;
  const totalTokens = promptTokens + completionTokens;
  const costUsd = round((promptTokens * agent.rateIn + completionTokens * agent.rateOut) / 1_000_000, 6);
  const modelSpanDuration = round(durationMs * rr(0.5, 0.74), 1);
  const ttft = round(Math.min(modelSpanDuration * rr(0.12, 0.3), 2400), 1);
  const traceId = uid();
  const errorMessage = pick([
    'upstream model timed out after 30s',
    'tool fetch failed with HTTP 503',
    'context window exceeded during synthesis',
    'rate limit reached for provider',
  ]);

  const finalOutput = failure
    ? `Run failed: ${errorMessage}.`
    : scenario.output;

  const rootSpan = {
    span_id: `sp_${sha(traceId + 'root').slice(0, 10)}`,
    parent_span_id: null,
    name: agent.name,
    entity_type: 'agent_run',
    status: failure ? 'error' : 'completed',
    start_offset_ms: 0,
    duration_ms: round(durationMs, 1),
    tokens: totalTokens,
    cost_usd: costUsd,
    input: {
      messages: [
        { role: 'system', content: agent.system },
        { role: 'user', content: scenario.input },
      ],
    },
    output: { text: finalOutput },
    output_parsed: failure ? { status: 'error', error: errorMessage } : { status: 'completed', text: finalOutput },
    children: [],
  };

  const modelSpan = {
    span_id: `sp_${sha(traceId + 'model').slice(0, 10)}`,
    parent_span_id: rootSpan.span_id,
    name: 'model_generate',
    entity_type: 'model',
    status: failure ? 'error' : 'completed',
    start_offset_ms: round(rr(30, 120), 1),
    duration_ms: modelSpanDuration,
    tokens: totalTokens,
    cost_usd: costUsd,
    model: agent.model,
    input: {
      model: agent.model,
      messages: [
        { role: 'system', content: agent.system },
        { role: 'user', content: scenario.input },
      ],
      temperature: 0.2,
    },
    output: failure ? { error: errorMessage } : { content: finalOutput },
    output_parsed: failure
      ? { model: agent.model, status: 'error', error: errorMessage, usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, cached_prompt_tokens: cached, reasoning_tokens: 0, total_tokens: totalTokens, cost_usd: costUsd } }
      : {
          model: agent.model,
          content: finalOutput,
          usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, cached_prompt_tokens: cached, reasoning_tokens: Math.floor(completionTokens * 0.1), total_tokens: totalTokens, cost_usd: costUsd },
        },
    error: failure ? errorMessage : null,
  };
  modelSpan.output_json = modelSpan.output_parsed;

  const children = [];
  if (agent.name === 'research-agent' || agent.name === 'data-analyst') {
    const retrieverDuration = round(Math.min(durationMs * 0.18, rr(180, 900)), 1);
    children.push({
      span_id: `sp_${sha(traceId + 'retriever').slice(0, 10)}`,
      parent_span_id: rootSpan.span_id,
      name: agent.name === 'data-analyst' ? 'schema_lookup' : 'vector_search',
      entity_type: 'retriever',
      status: 'completed',
      start_offset_ms: round(rr(10, 60), 1),
      duration_ms: retrieverDuration,
      tokens: Math.round(promptTokens * 0.08),
      cost_usd: 0,
      input: { query: scenario.input.slice(0, 120) },
      output: { documents: ri(2, 6) },
      output_parsed: { documents: ri(2, 6) },
      children: [],
    });
  }
  children.push(modelSpan);

  const toolCount = ri(1, 2);
  for (let t = 0; t < toolCount; t++) {
    const toolName = pick(agent.tools);
    const toolDuration = round(Math.min(Math.max(60, durationMs * rr(0.08, 0.22)), 1800), 1);
    const latestStart = Math.max(modelSpan.start_offset_ms, durationMs - toolDuration - 20);
    const toolFailed = failure && t === toolCount - 1 && R() < 0.6;
    children.push({
      span_id: `sp_${sha(traceId + 'tool' + t).slice(0, 10)}`,
      parent_span_id: rootSpan.span_id,
      name: toolName,
      entity_type: 'tool',
      status: toolFailed ? 'error' : 'completed',
      start_offset_ms: round(Math.min(latestStart + t * 40, Math.max(0, durationMs - toolDuration - 5)), 1),
      duration_ms: toolDuration,
      tokens: 0,
      cost_usd: 0,
      input: toolName === 'sql_query' ? { sql: 'SELECT ... FROM orders' } : { query: scenario.tag, trace: traceId.slice(0, 8) },
      output: toolFailed ? { error: 'HTTP 503 from downstream service' } : { ok: true, items: ri(1, 5) },
      output_parsed: toolFailed ? { error: 'HTTP 503 from downstream service' } : { ok: true, items: ri(1, 5) },
      error: toolFailed ? 'HTTP 503 from downstream service' : null,
      children: [],
    });
  }

  if (agent.name === 'research-agent' || agent.name === 'code-review-agent') {
    const subagent = {
      span_id: `sp_${sha(traceId + 'subagent').slice(0, 10)}`,
      parent_span_id: rootSpan.span_id,
      name: 'subagent:reviewer',
      entity_type: 'subagent',
      status: failure ? 'error' : 'completed',
      start_offset_ms: round(Math.min(modelSpan.start_offset_ms + modelSpanDuration * 0.5, durationMs * 0.5), 1),
      duration_ms: round(Math.min(durationMs * 0.22, 1500), 1),
      tokens: 0,
      cost_usd: 0,
      input: { task: 'Verify claims against sources' },
      output: { verdict: 'looks consistent' },
      output_parsed: { verdict: 'looks consistent' },
      children: [
        {
          span_id: `sp_${sha(traceId + 'subagent_tool').slice(0, 10)}`,
          parent_span_id: null,
          name: 'verify_sources',
          entity_type: 'tool',
          status: 'completed',
          start_offset_ms: 40,
          duration_ms: round(Math.min(durationMs * 0.12, 620), 1),
          tokens: 0,
          cost_usd: 0,
          input: { claims: 3 },
          output: { checked: 3, mismatches: 0 },
          output_parsed: { checked: 3, mismatches: 0 },
          children: [],
        },
      ],
    };
    subagent.children[0].parent_span_id = subagent.span_id;
    children.push(subagent);
  }

  if (agent.name === 'support-agent' || agent.name === 'triage-agent') {
    const guardrail = {
      span_id: `sp_${sha(traceId + 'guardrail').slice(0, 10)}`,
      parent_span_id: rootSpan.span_id,
      name: 'policy_guardrail',
      entity_type: 'guardrail',
      status: 'completed',
      start_offset_ms: round(Math.max(0, durationMs - rr(120, 380)), 1),
      duration_ms: round(rr(40, 160), 1),
      tokens: 0,
      cost_usd: 0,
      input: { text: finalOutput.slice(0, 200) },
      output: { flagged: false },
      output_parsed: { flagged: false },
      children: [],
    };
    children.push(guardrail);
  }
  rootSpan.children = children;

  const flatSpans = [];
  const flatten = (nodes) => {
    for (const node of nodes) {
      flatSpans.push(node);
      if (node.children?.length) flatten(node.children);
    }
  };
  flatten([rootSpan]);

  const trace = {
    trace_id: traceId,
    agent_name: agent.name,
    name: agent.name,
    status: failure ? 'error' : 'completed',
    start_time: round(start, 3),
    end_time: round(end, 3),
    duration_ms: round(durationMs, 1),
    latency_ms: round(durationMs, 1),
    ttft_ms: ttft,
    total_tokens: totalTokens,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    cost_usd: costUsd,
    span_count: flatSpans.length,
    input_prompt: scenario.input,
    output_preview: finalOutput.slice(0, 280),
    final_output: finalOutput,
    model: agent.model,
    tags: [env, scenario.tag],
    session_id: null,
    checkpoint: R() < 0.2 ? { run_id: `run_${sha(traceId).slice(0, 8)}`, revision: ri(1, 6) } : null,
    scores: [],
    spans: flatSpans,
    span_tree: [rootSpan],
    session_messages: null,
    metadata: {
      provider: agent.model.startsWith('gpt') ? 'openai' : agent.model.startsWith('claude') ? 'anthropic' : agent.model.startsWith('gemini') ? 'gemini' : 'mock',
      environment: env,
      temperature: 0.2,
      attempt: failure ? 1 : 0,
    },
    extra: { region: 'local', runtime: 'ish-server-mock' },
  };

  const scores = [];
  if (R() < 0.56) {
    const correctness = failure ? rr(0.05, 0.34) : R() < 0.16 ? rr(0.2, 0.48) : rr(0.62, 1);
    scores.push(makeScore(trace, 'correctness', round(correctness, 2), pick(['human', 'llm_judge', 'heuristic'])));
    if (R() < 0.5) scores.push(makeScore(trace, 'helpfulness', round(failure ? rr(0.1, 0.4) : rr(0.45, 1), 2), 'llm_judge'));
    if (R() < 0.28) scores.push(makeScore(trace, 'grounded', R() > 0.25, 'heuristic'));
  }
  trace.scores = scores;

  if (!failure && agent.name === 'support-agent' && R() < 0.22) {
    const checkpointState = {
      step: 'awaiting_customer_confirmation',
      order_id: `#${ri(57000, 58999)}`,
      suggested_action: pick(['replacement', 'refund', 'exchange']),
      verified_facts: ['delivered_within_30_days', 'item_damaged'],
    };
    trace.checkpoint = {
      run_id: `run_${sha(traceId).slice(0, 8)}`,
      revision: ri(1, 8),
      state_sha256: sha(JSON.stringify(checkpointState)),
    };
    trace.metadata.checkpoint_state = checkpointState;
  }

  return { trace, modelSpan, rootSpan };
}

for (let i = 0; i < 168; i++) {
  const { trace } = buildTraceRecord(i);
  traces.push(trace);
  traceDetails.set(trace.trace_id, trace);
}
traces.sort((a, b) => b.start_time - a.start_time);

/* Sessions built from groups of same-agent traces */
const sessionSummaries = new Map();
{
  let created = 0;
  for (const agent of AGENTS) {
    const pool = traces.filter((t) => t.agent_name === agent.name && t.status === 'completed').slice(0, 9);
    for (let g = 0; g + 2 < pool.length && created < 12; g += 3) {
      const group = pool.slice(g, g + 3).sort((a, b) => a.start_time - b.start_time);
      const sessionId = `sess_${sha(agent.name + g).slice(0, 12)}`;
      const messages = [];
      for (const trace of group) {
        trace.session_id = sessionId;
        messages.push({ role: 'user', content: trace.input_prompt, created_at: trace.start_time, trace_id: trace.trace_id });
        if (agent.name === 'research-agent' && messages.length === 2) {
          messages.push({ role: 'tool', content: JSON.stringify({ tool: 'web_search', results: 4 }), created_at: trace.start_time + 0.4, tool_calls: [{ name: 'web_search', arguments: { query: trace.input_prompt.slice(0, 40) } }] });
        }
        messages.push({ role: 'assistant', content: trace.final_output, created_at: trace.end_time, trace_id: trace.trace_id });
      }
      const summary = {
        session_id: sessionId,
        title: group[0].input_prompt.slice(0, 70),
        message_count: messages.length,
        created_at: group[0].start_time,
        updated_at: group[group.length - 1].end_time,
      };
      sessions.set(sessionId, { summary, messages, traceIds: group.map((t) => t.trace_id) });
      sessionSummaries.set(sessionId, summary);
      created++;
    }
  }
}

/* Evaluations */
const evaluationRuns = [
  {
    run_id: 'eval_support_2026_12_18',
    dataset: 'support-qa',
    passed: 46,
    failed: 4,
    total: 50,
    created_at: NOW - 5 * DAY,
  },
  {
    run_id: 'eval_triage_2026_12_15',
    dataset: 'ticket-triage',
    passed: 28,
    failed: 2,
    total: 30,
    created_at: NOW - 8 * DAY,
  },
  {
    run_id: 'eval_research_2026_12_10',
    dataset: 'research-brief',
    passed: 19,
    failed: 6,
    total: 25,
    created_at: NOW - 13 * DAY,
  },
].map((run) => {
  const artifact = JSON.stringify(
    {
      suite: run.dataset,
      generated_at: new Date(run.created_at * 1000).toISOString(),
      pass_rate: round(run.passed / run.total, 3),
      cases: [
        { name: 'replacement_window_reply', passed: true, score: 0.94, latency_ms: 2840 },
        { name: 'duplicate_charge_refund', passed: true, score: 0.88, latency_ms: 3120 },
        { name: 'missing_login_code', passed: run.run_id !== 'eval_triage_2026_12_15', score: 0.71, latency_ms: 2200 },
        { name: 'sql_top_skus', passed: true, score: 0.9, latency_ms: 4100 },
      ],
      notes: 'Imported benchmark report.',
    },
    null,
    2,
  );
  return {
    ...run,
    artifact,
    input_sha256: sha(run.dataset + run.created_at),
    report_sha256: sha(artifact),
  };
});
const evaluationAgentMetrics = [
  { agent_name: 'support-agent', traces: 142, mean_latency_ms: 2410.5, p50_latency_ms: 1900.2, p95_latency_ms: 6240.8, mean_tokens: 1820.4, mean_cost_usd: 0.0084 },
  { agent_name: 'research-agent', traces: 78, mean_latency_ms: 4320.1, p50_latency_ms: 3600.0, p95_latency_ms: 9820.3, mean_tokens: 2510.9, mean_cost_usd: 0.0192 },
  { agent_name: 'code-review-agent', traces: 64, mean_latency_ms: 3120.7, p50_latency_ms: 2700.4, p95_latency_ms: 7120.2, mean_tokens: 1460.2, mean_cost_usd: 0.0014 },
  { agent_name: 'data-analyst', traces: 41, mean_latency_ms: 2890.4, p50_latency_ms: 2400.1, p95_latency_ms: 6430.9, mean_tokens: 1520.6, mean_cost_usd: 0.0102 },
  { agent_name: 'triage-agent', traces: 39, mean_latency_ms: 980.2, p50_latency_ms: 840.0, p95_latency_ms: 2210.5, mean_tokens: 420.1, mean_cost_usd: 0.0005 },
];

/* Workflows */
const workflowStore = new Map();
function seedWorkflow(workflowId, steps, claims) {
  const records = steps.map((step, index) => ({
    snapshot_id: `snap_${sha(workflowId + index).slice(0, 10)}`,
    workflow_id: workflowId,
    step_key: step.key,
    step_name: step.name,
    status: step.status,
    duration_ms: step.duration,
    attempt: step.attempt ?? 1,
    memoized_replay_hit: Boolean(step.replay),
    created_at: NOW - (step.hoursAgo ?? 2) * HOUR + index * 30,
    input: step.input,
    output: step.output,
    error: step.error ?? null,
  }));
  workflowStore.set(workflowId, {
    workflow_id: workflowId,
    steps: records,
    claims: claims ?? steps.map((step, index) => ({ step_key: step.key, step_name: step.name, status: step.status, attempt: step.attempt ?? 1, claimed_by: 'runner-1', snapshot_id: records[index].snapshot_id })),
  });
}
seedWorkflow(
  'wf_order_triage_7c1a',
  [
    { key: 'fetch_order', name: 'fetch_order', status: 'completed', duration: 124.2, input: { order_id: '#58231' }, output: { status: 'delivered', delivered_at: '2026-12-18' }, hoursAgo: 3 },
    { key: 'classify_intent', name: 'classify_intent', status: 'completed', duration: 342.8, input: { message: 'cracked screen' }, output: { intent: 'replacement', confidence: 0.93 }, hoursAgo: 3 },
    { key: 'create_replacement', name: 'create_replacement', status: 'completed', duration: 890.4, attempt: 2, replay: true, input: { order_id: '#58231', reason: 'damaged' }, output: { replacement_id: 'rpl_8841', replayed: true }, hoursAgo: 3 },
    { key: 'notify_customer', name: 'notify_customer', status: 'completed', duration: 214.6, input: { template: 'replacement_started' }, output: { email_id: 'msg_2f19' }, hoursAgo: 3 },
  ],
);
seedWorkflow(
  'wf_research_brief_9b2d',
  [
    { key: 'plan_queries', name: 'plan_queries', status: 'completed', duration: 410.5, input: { topic: 'durable workflows' }, output: { queries: ['durable agent workflows', 'checkpoint replay'] }, hoursAgo: 5 },
    { key: 'fetch_sources', name: 'fetch_sources', status: 'failed', duration: 5020.1, attempt: 2, error: 'HTTP 503 from sources service', input: { queries: 2 }, output: null, hoursAgo: 5 },
    { key: 'synthesize', name: 'synthesize', status: 'pending', duration: 0, input: null, output: null, hoursAgo: 5 },
  ],
  [
    { step_key: 'plan_queries', step_name: 'plan_queries', status: 'completed', attempt: 1 },
    { step_key: 'fetch_sources', step_name: 'fetch_sources', status: 'failed', attempt: 2 },
    { step_key: 'synthesize', step_name: 'synthesize', status: 'pending', attempt: 1 },
  ],
);
seedWorkflow('wf_nightly_eval_3f4e', [
  { key: 'load_dataset', name: 'load_dataset', status: 'completed', duration: 96.2, input: { split: 'test' }, output: { examples: 50 }, hoursAgo: 9 },
  { key: 'run_agent', name: 'run_agent', status: 'completed', duration: 6402.3, input: { model: 'gpt-4o-mini' }, output: { runs: 50, passed: 46 }, hoursAgo: 9 },
  { key: 'publish_report', name: 'publish_report', status: 'completed', duration: 72.1, attempt: 2, replay: true, input: { run_id: 'eval_support_2026_12_18' }, output: { report_sha256: 'a81f…' }, hoursAgo: 9 },
]);
seedWorkflow(
  'wf_order_triage_5a6b',
  [
    { key: 'fetch_order', name: 'fetch_order', status: 'completed', duration: 138.9, input: { order_id: '#58104' }, output: { status: 'delivered' }, hoursAgo: 0.4 },
    { key: 'classify_intent', name: 'classify_intent', status: 'completed', duration: 301.3, input: { message: 'too small' }, output: { intent: 'return', confidence: 0.96 }, hoursAgo: 0.4 },
    { key: 'create_return', name: 'create_return', status: 'in_progress', duration: 0, input: { order_id: '#58104' }, output: null, hoursAgo: 0.4 },
  ],
);

/* Checkpoints, side effects, approvals, blackboard, skills, keys, quotas, audit */
const checkpoints = [];
{
  const statuses = ['completed', 'in_flight', 'uncertain', 'completed', 'in_flight'];
  statuses.forEach((status, index) => {
    const state = {
      step: ['notify_customer', 'create_return', 'charge_payment', 'synthesize', 'publish_report'][index],
      run_id: `run_${sha('checkpoint' + index).slice(0, 10)}`,
      sequence: index + 2,
      facts: { order_id: `#${58100 + index * 17}`, retries: index === 2 ? 2 : 0 },
    };
    checkpoints.push({
      run_id: `run_${sha('checkpoint' + index).slice(0, 10)}`,
      status,
      revision: index + 1,
      sequence: index + 2,
      state_sha256: sha(JSON.stringify(state)),
      state,
      created_at: NOW - (index + 1) * 2.5 * HOUR,
    });
  });
}

const sideEffects = [
  { intent_id: 'se_01_send_email', tool_name: 'send_email', step_id: 'notify_customer', status: 'manual_reconciliation_required', capability_tier: 'tier_3_external', idempotency_key: 'email:order-58231:replacement', arguments: { to: 'maya@example.com', template: 'replacement_started', order_id: '#58231' }, created_at: NOW - 3 * HOUR },
  { intent_id: 'se_02_charge_payment', tool_name: 'charge_payment', step_id: 'create_replacement', status: 'uncertain', capability_tier: 'tier_3_external', idempotency_key: 'payment:order-58104:return-label', arguments: { amount_usd: 0, reason: 'prepaid_return_label' }, created_at: NOW - 2.2 * HOUR },
  { intent_id: 'se_03_update_crm', tool_name: 'update_crm', step_id: 'notify_customer', status: 'completed', capability_tier: 'tier_2_write', idempotency_key: 'crm:order-58099:note', arguments: { note: 'Replacement approved' }, created_at: NOW - 5 * HOUR },
  { intent_id: 'se_04_refund', tool_name: 'issue_refund', step_id: 'refund_order', status: 'manual_reconciliation_required', capability_tier: 'tier_3_external', idempotency_key: 'refund:order-57790:warranty', arguments: { order_id: '#57790', amount_usd: 89.0, reason: 'warranty claim' }, created_at: NOW - DAY },
];

const approvals = [
  { snapshot_id: 'apr_7f3a91', status: 'pending', revision: 1, created_at: NOW - 40 * 60, updated_at: NOW - 40 * 60, payload: { tool_name: 'issue_refund', tool: 'issue_refund', workflow_id: 'wf_order_triage_7c1a', run_id: 'run_9c12ab', requested_by: 'support-agent', reason: 'Customer reported a duplicate charge.', arguments: { order_id: '#57790', amount_usd: 89.0, reason: 'warranty claim' } } },
  { snapshot_id: 'apr_2b8e44', status: 'pending', revision: 1, created_at: NOW - 2 * HOUR, updated_at: NOW - 2 * HOUR, payload: { tool_name: 'send_email', tool: 'send_email', workflow_id: 'wf_order_triage_7c1a', run_id: 'run_4e77aa', requested_by: 'support-agent', reason: 'Send prepaid return label to the customer.', arguments: { to: 'maya@example.com', template: 'replacement_started' } } },
  { snapshot_id: 'apr_9a12c0', status: 'approved', revision: 2, created_at: NOW - 6 * HOUR, updated_at: NOW - 5.6 * HOUR, payload: { tool_name: 'update_crm', tool: 'update_crm', workflow_id: 'wf_order_triage_7c1a', run_id: 'run_7721bb', requested_by: 'support-agent', reason: 'Add replacement note to customer record.', arguments: { note: 'Replacement approved', order_id: '#58231' } }, resolution: { decision: 'approve', note: 'Verified against order record.', at: NOW - 5.6 * HOUR } },
  { snapshot_id: 'apr_1c55de', status: 'rejected', revision: 2, created_at: NOW - 9 * HOUR, updated_at: NOW - 8.4 * HOUR, payload: { tool_name: 'issue_refund', tool: 'issue_refund', workflow_id: 'wf_order_triage_9b2d', run_id: 'run_7711aa', requested_by: 'support-agent', reason: 'Refund without return.', arguments: { order_id: '#58104', amount_usd: 129.0 } }, resolution: { decision: 'reject', note: 'Return must be scanned before a refund.', at: NOW - 8.4 * HOUR } },
];

const blackboard = new Map([
  ['studio.release-note', { value: { checks: ['policy', 'latency', 'tool output'], owner: 'platform-team', status: 'reviewed', summary: 'Local trace review completed' }, revision: 1, author: 'Studio preview', timestamp: NOW - 2 * HOUR }],
  ['customer.context', { value: { customer_id: 'c_58231', tier: 'gold', open_ticket: true, last_order: '#58231' }, revision: 3, author: 'support-agent', timestamp: NOW - 3 * HOUR }],
  ['support.playbook', { value: { escalate_after_hours: 24, refund_limit_usd: 50, replacement_window_days: 30 }, revision: 2, author: 'ops', timestamp: NOW - DAY }],
  ['routing.feature-flags', { value: { new_triage_flow: true, shadow_eval: false, rollout_percent: 25 }, revision: 1, author: 'admin', timestamp: NOW - 2 * DAY }],
  ['eval.baseline', { value: 'support-reply v3 · gpt-4o · 2026-12-22', revision: 4, author: 'studio', timestamp: NOW - 5 * HOUR }],
]);

const skills = [
  { id: 'skill_support_reply', name: 'support-reply', description: 'Grounded customer support replies with a concrete next step.', prompt: 'You are a calm, precise support agent for an online store. Resolve the customer issue in three sentences or fewer. Never promise refunds you cannot verify. Always end with the concrete next step.\n\nCustomer: {customer_name}\nOrder context:\n{context}\n\nMessage: {input}', created_at: NOW - 20 * DAY, updated_at: NOW - 2 * DAY },
  { id: 'skill_ticket_triage', name: 'ticket-triage', description: 'Classify tickets into category, priority, and summary JSON.', prompt: 'Classify the support ticket into one of: billing, shipping, returns, technical, account.\n\nTicket: {input}\n\nRespond with JSON: {"category": "...", "priority": "low|normal|high|urgent", "summary": "..."}\nKeep the summary under 20 words.', created_at: NOW - 18 * DAY, updated_at: NOW - 5 * DAY },
  { id: 'skill_sql_answer', name: 'sql-answer', description: 'Turn a business question into a read-only SQLite query.', prompt: 'You translate business questions into a single read-only SQLite SELECT statement. Return SQL in one fenced block, then one sentence that explains it.\n\nSchema:\n{context}\n\nQuestion: {question}', created_at: NOW - 9 * DAY, updated_at: NOW - 3 * DAY },
  { id: 'skill_research_brief', name: 'research-brief', description: 'Executive research brief with three findings and one risk.', prompt: 'Write a short research brief about {topic} for a {language}-speaking executive audience. List three findings and one risk.', created_at: NOW - 12 * DAY, updated_at: NOW - 12 * DAY },
  { id: 'skill_code_review', name: 'code-review', description: 'Focused review: concrete bugs, missing tests, and risk.', prompt: 'Review the diff carefully. List concrete bugs first, then missing tests, then smaller suggestions. Be direct and specific. Diff:\n{input}', created_at: NOW - 7 * DAY, updated_at: NOW - 7 * DAY },
];
const skillRevisions = new Map();
skills.forEach((skill) => {
  const revisions = [
    { revision_id: `rev_${sha(skill.id + '2').slice(0, 10)}`, version: 'v2', name: skill.name, description: skill.description, prompt: skill.prompt, created_at: skill.updated_at, message: 'Add concrete next step requirement' },
    { revision_id: `rev_${sha(skill.id + '1').slice(0, 10)}`, version: 'v1', name: skill.name, description: skill.description, prompt: skill.prompt.replace(' Always end with the concrete next step.', '').replace('\nKeep the summary under 20 words.', ''), created_at: skill.created_at, message: 'Initial version' },
  ];
  skillRevisions.set(skill.id, revisions);
});

const apiKeys = [
  { key_hash_prefix: 'ish_7c2a91f4', name: 'local-dev', tenant: 'default', role: 'developer', created_at: NOW - 30 * DAY, last_used_at: NOW - 120, revoked_at: null },
  { key_hash_prefix: 'ish_2f9b40de', name: 'ci-pipeline', tenant: 'default', role: 'developer', created_at: NOW - 14 * DAY, last_used_at: NOW - 4 * HOUR, revoked_at: null },
  { key_hash_prefix: 'ish_b1c8e5aa', name: 'auditor-readonly', tenant: 'default', role: 'auditor', created_at: NOW - 21 * DAY, last_used_at: NOW - 2 * DAY, revoked_at: null },
  { key_hash_prefix: 'ish_0d4e77c2', name: 'old-laptop', tenant: 'default', role: 'developer', created_at: NOW - 60 * DAY, last_used_at: NOW - 20 * DAY, revoked_at: NOW - 10 * DAY },
];

const quotas = [
  { tenant: 'default', max_traces: 100000, max_tokens: 50000000, max_cost_usd: 500, max_requests_per_minute: 600, used_traces: traces.length, used_tokens: traces.reduce((sum, t) => sum + t.total_tokens, 0), used_cost_usd: round(traces.reduce((sum, t) => sum + t.cost_usd, 0), 2), used_requests_per_minute: 42 },
  { tenant: 'support', max_traces: 50000, max_tokens: 20000000, max_cost_usd: 250, max_requests_per_minute: 300, used_traces: 18320, used_tokens: 8340000, used_cost_usd: 112.4, used_requests_per_minute: 118 },
  { tenant: 'research', max_traces: 20000, max_tokens: 10000000, max_cost_usd: 200, max_requests_per_minute: 120, used_traces: 4210, used_tokens: 4620000, used_cost_usd: 61.8, used_requests_per_minute: 16 },
];

const auditLog = [];
{
  const actions = ['trace.ingest', 'chat.complete', 'approval.approved', 'key.issued', 'blackboard.write', 'skill.update', 'side_effect.reconcile', 'score.create', 'workflow.step'];
  const actors = ['support-agent', 'studio', 'admin', 'runner-1', 'system'];
  let prevHash = '0'.repeat(64);
  for (let i = 0; i < 48; i++) {
    const entry = {
      id: `aud_${sha('audit' + i).slice(0, 10)}`,
      seq: i + 1,
      timestamp: NOW - (48 - i) * rr(40, 120) * 60,
      actor: pick(actors),
      action: pick(actions),
      resource: pick(['trace', 'approval', 'key', 'blackboard', 'skill', 'side-effect', 'score', 'workflow']),
      tenant: 'default',
      detail: { note: 'Recorded by ish-server', ip: '127.0.0.1' },
      prev_hash: prevHash,
    };
    entry.hash = sha(prevHash + entry.action + entry.timestamp);
    prevHash = entry.hash;
    auditLog.push(entry);
  }
}

function appendAudit(actor, action, resource, detail) {
  const prev = auditLog[auditLog.length - 1];
  const entry = {
    id: `aud_${uid().slice(0, 10)}`,
    seq: (prev?.seq ?? 0) + 1,
    timestamp: NOW,
    actor,
    action,
    resource,
    tenant: 'default',
    detail: detail ?? {},
    prev_hash: prev?.hash ?? '0'.repeat(64),
  };
  entry.hash = sha(entry.prev_hash + entry.action + entry.timestamp + JSON.stringify(entry.detail));
  auditLog.push(entry);
}

/* ------------------------------- helpers -------------------------------- */

function traceSummary(trace) {
  const { spans, span_tree, session_messages, ...summary } = trace;
  return summary;
}

function listTraces(query) {
  let rows = traces.filter((trace) => {
    if (query.status && String(trace.status).toLowerCase() !== query.status.toLowerCase()) return false;
    if (query.agent_name && trace.agent_name !== query.agent_name) return false;
    if (query.min_duration_ms && trace.duration_ms < Number(query.min_duration_ms)) return false;
    if (query.min_tokens && trace.total_tokens < Number(query.min_tokens)) return false;
    if (query.start_after && trace.start_time < Number(query.start_after)) return false;
    if (query.start_before && trace.start_time > Number(query.start_before)) return false;
    if (query.search) {
      const haystack = `${trace.trace_id} ${trace.agent_name} ${trace.input_prompt} ${trace.final_output} ${(trace.tags ?? []).join(' ')}`.toLowerCase();
      if (!haystack.includes(String(query.search).toLowerCase())) return false;
    }
    return true;
  });
  const sort = query.sort || 'start_time';
  if (sort === 'duration') rows = [...rows].sort((a, b) => b.duration_ms - a.duration_ms);
  else if (sort === 'tokens') rows = [...rows].sort((a, b) => b.total_tokens - a.total_tokens);
  else rows = [...rows].sort((a, b) => b.start_time - a.start_time);
  const total = rows.length;
  const limit = Math.min(500, Math.max(1, Number(query.limit || 50)));
  const offset = Math.max(0, Number(query.offset || 0));
  return {
    traces: rows.slice(offset, offset + limit).map(traceSummary),
    total_count: total,
    agents: [...new Set(traces.map((t) => t.agent_name))].sort(),
  };
}

function computeAnalytics(startAfter, startBefore) {
  const rows = traces.filter((trace) => {
    if (startAfter && trace.start_time < startAfter) return false;
    if (startBefore && trace.start_time > startBefore) return false;
    return true;
  });
  const failed = rows.filter((t) => t.status === 'error' || t.status === 'failed').length;
  const tokens = rows.reduce((sum, t) => sum + t.total_tokens, 0);
  const cost = rows.reduce((sum, t) => sum + t.cost_usd, 0);
  const promptTokens = rows.reduce((sum, t) => sum + (t.prompt_tokens ?? 0), 0);
  const cachedTokens = rows.reduce((sum, t) => {
    const modelSpan = (t.spans ?? []).find((s) => s.entity_type === 'model');
    const usage = modelSpan?.output_parsed?.usage ?? {};
    return sum + (usage.cached_prompt_tokens ?? 0);
  }, 0);
  const durations = rows.map((t) => t.duration_ms);
  const modelMap = new Map();
  const agentMap = new Map();
  for (const trace of rows) {
    const m = modelMap.get(trace.model) ?? { model: trace.model, tokens: 0, cost_usd: 0, traces: 0 };
    m.tokens += trace.total_tokens;
    m.cost_usd += trace.cost_usd;
    m.traces += 1;
    modelMap.set(trace.model, m);
    const a = agentMap.get(trace.agent_name) ?? { agent_name: trace.agent_name, traces: 0, passed: 0, failed: 0, durations: [], tokens: 0, cost_usd: 0 };
    a.traces += 1;
    a.tokens += trace.total_tokens;
    a.cost_usd += trace.cost_usd;
    a.durations.push(trace.duration_ms);
    if (trace.status === 'error' || trace.status === 'failed') a.failed += 1;
    else a.passed += 1;
    agentMap.set(trace.agent_name, a);
  }
  const bucketSize = startAfter && NOW - startAfter <= 26 * HOUR ? HOUR : HOUR;
  const volumeMap = new Map();
  for (const trace of rows) {
    const bucket = Math.floor(trace.start_time / bucketSize) * bucketSize;
    const entry = volumeMap.get(bucket) ?? { bucket_start: bucket, traces: 0, tokens: 0 };
    entry.traces += 1;
    entry.tokens += trace.total_tokens;
    volumeMap.set(bucket, entry);
  }
  return {
    total_traces: rows.length,
    failed_traces: failed,
    error_rate: rows.length ? failed / rows.length : 0,
    tokens_processed: tokens,
    total_cost_usd: round(cost, 4),
    prompt_cache_hit_ratio: promptTokens ? round(cachedTokens / promptTokens, 4) : null,
    models: [...modelMap.values()].map((m) => ({ ...m, cost_usd: round(m.cost_usd, 4) })).sort((a, b) => b.tokens - a.tokens),
    agents: [...agentMap.values()].map((a) => ({
      agent_name: a.agent_name,
      traces: a.traces,
      passed: a.passed,
      failed: a.failed,
      mean_latency_ms: round(a.durations.reduce((s, v) => s + v, 0) / Math.max(1, a.durations.length), 2),
      p50_latency_ms: round(percentile(a.durations, 50), 2),
      p95_latency_ms: round(percentile(a.durations, 95), 2),
      mean_tokens: round(a.tokens / Math.max(1, a.traces), 2),
      mean_cost_usd: round(a.cost_usd / Math.max(1, a.traces), 6),
      tokens: a.tokens,
      cost_usd: round(a.cost_usd, 4),
    })),
    volume: [...volumeMap.values()].sort((a, b) => a.bucket_start - b.bucket_start),
    latency: {
      p50_ms: round(percentile(durations, 50), 2),
      p95_ms: round(percentile(durations, 95), 2),
      p99_ms: round(percentile(durations, 99), 2),
      mean_ms: round(durations.reduce((s, v) => s + v, 0) / Math.max(1, durations.length), 2),
    },
  };
}

/* ------------------------------- mock model ------------------------------ */

function assistantReply(message, options = {}) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  if (lower.includes('summarize') && lower.includes('telemetry')) {
    return 'Here is the telemetry available in this workspace:\n\n- Recent traces across five agents, stored in SQLite.\n- Token, cost, and prompt-cache usage on every trace.\n- Human feedback scores and evaluation runs.\n- Durable workflows, checkpoints, and pending approvals.\n\nOpen **Traces & Threads** to inspect a single run, or **Analytics** for the aggregate view. Every new chat turn is also recorded as a trace.';
  }
  if (lower.includes('hello') || lower.includes('hi ') || lower === 'hi') {
    return "Hello! I'm running on the local mock provider, so no external model is called. Ask me to summarize telemetry, check recent errors, or review a prompt, and every turn will be recorded as a trace.";
  }
  if (lower.includes('error') || lower.includes('failing') || lower.includes('fail')) {
    return `I reviewed recent runs for failure patterns:\n\n- Failed runs cluster around upstream timeouts and tool HTTP errors.\n- Errors are usually shorter than normal runs and score low on correctness.\n- Recommended next step: filter traces with \`status:error\`, add a few to the QA queue, and check tool retries.\n\n_Request: ${text.slice(0, 120)}_`;
  }
  const topic = text.length > 140 ? `${text.slice(0, 140)}…` : text;
  return `Here is a concise response for: "${topic}"\n\n1. I checked the context available in this workspace.\n2. The main point is captured above, with assumptions kept explicit.\n3. Next step: open the recorded trace to inspect spans, token usage, and timing.\n\nThis answer comes from the local mock provider.${options.provider && options.provider !== 'mock' ? ` (provider: ${options.provider})` : ''}`;
}

function judgeReply(promptText) {
  const prompt = String(promptText || '');
  const isCluster = /cluster/i.test(prompt) && /subcategor/i.test(prompt);
  if (isCluster) {
    const ids = [...prompt.matchAll(/id=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    const titles = [
      { title: 'Billing and duplicate charges', description: 'Customers disputing duplicate or unexpected charges.', failure_mode: 'Billing verification gaps', subcategories: [{ title: 'Duplicate charge', count: 4 }, { title: 'Refund timing', count: 2 }] },
      { title: 'Delivery delays and tracking', description: 'Questions about late or missing deliveries and address changes.', failure_mode: 'Carrier tracking gaps', subcategories: [{ title: 'Late delivery', count: 3 }, { title: 'Address change', count: 2 }] },
      { title: 'Damaged items and returns', description: 'Requests for replacements, exchanges, or returns of damaged or wrong items.', failure_mode: 'Incomplete return flow', subcategories: [{ title: 'Cracked screen', count: 2 }, { title: 'Wrong size', count: 3 }] },
      { title: 'Account access and login', description: 'Locked accounts and missing one-time codes.', failure_mode: 'Upstream provider errors', subcategories: [{ title: 'One-time code missing', count: 2 }, { title: 'Locked out', count: 1 }] },
    ];
    const clusters = titles.map((cluster, index) => ({ ...cluster, examples: ids.filter((_, i) => i % titles.length === index).slice(0, 6) }));
    return JSON.stringify({
      summary: 'Recent traffic splits mainly into billing disputes, delivery tracking, damaged-item returns, and account access issues. Billing and delivery clusters carry most of the failed runs.',
      clusters,
    });
  }
  if (/"winner"|winner/i.test(prompt)) {
    const a = prompt.match(/Answer A:([\s\S]*?)Answer B:/i)?.[1] ?? '';
    const b = prompt.match(/Answer B:([\s\S]*?)(?:Reference:|$)/i)?.[1] ?? '';
    const winner = b.trim().length > a.trim().length + 20 ? 'B' : 'A';
    return JSON.stringify({ winner, reasoning: `${winner} is more specific and gives a clearer next step.` });
  }
  const booleanJudge = /"score":\s*true|true\|false|true or false|Decide if/i.test(prompt);
  const candidate = prompt.match(/Candidate answer:([\s\S]*?)(?:\n\nRespond|$)/i)?.[1] ?? prompt;
  const reference = prompt.match(/Reference answer:([\s\S]*?)Candidate answer:/i)?.[1] ?? '';
  const candidateText = candidate.toLowerCase();
  let score = 4;
  if (/may be eligible|contact support|not sure|cannot help|try again/.test(candidateText)) score -= 2;
  if (/started|opened|within|email|confirmed|label|claim/.test(candidateText)) score += 1;
  if (reference && candidate.trim().length > reference.trim().length * 0.5 && candidate.trim().length < reference.trim().length * 1.6) score += 0;
  score = Math.max(1, Math.min(5, score));
  if (booleanJudge) {
    const grounded = score >= 3 && !/may be eligible|not sure/.test(candidateText);
    return JSON.stringify({ score: grounded, reasoning: grounded ? 'The answer is grounded in the provided context.' : 'The answer hedges or omits facts from the context.' });
  }
  return JSON.stringify({ score, reasoning: score >= 4 ? 'Accurate, specific, and gives a clear next step.' : 'Partially correct but misses a concrete next step or fact.' });
}

function decideReply(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = String(body.system_prompt || messages.find((m) => m.role === 'system')?.content || '');
  const user = String(
    messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n') || body.prompt || '',
  );
  const promptText = `${system}\n\n${user}`;
  const wantsJson = body.response_format === 'json' || /respond with (only )?json|return only json|"score"|"winner"|clusters/i.test(promptText);
  let content;
  if (/"score"|"winner"|clusters|grade|grading|candidate answer|decide if/i.test(promptText)) content = judgeReply(promptText);
  else if (wantsJson) content = JSON.stringify({ result: 'ok' });
  else content = assistantReply(user, { provider: body.provider || 'mock' });
  const promptTokens = Math.max(20, Math.round((promptText.length + user.length) / 4));
  const completionTokens = Math.max(12, Math.round(content.length / 4));
  return {
    content,
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens, cost_usd: body.provider && body.provider !== 'mock' ? round((promptTokens + completionTokens) * 0.000004, 6) : 0 },
    latency_ms: 420,
    provider: body.provider || 'mock',
    model: body.model || 'mock',
  };
}

/* ------------------------------- HTTP server ----------------------------- */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function makeChatTrace({ message, reply, sessionId, provider, model, start, end, workspaceTools, skillId, traceId }) {
  const durationMs = Math.max(120, round((end - start) * 1000, 1));
  const promptTokens = Math.max(24, Math.round((message.length + 120) / 4));
  const completionTokens = Math.max(16, Math.round(reply.length / 4));
  const totalTokens = promptTokens + completionTokens;
  const resolvedModel = model || (provider === 'mock' || !provider ? 'mock' : provider);
  const costUsd = provider && provider !== 'mock' ? round((promptTokens * 2.5 + completionTokens * 10) / 1_000_000, 6) : 0;
  const rootSpan = {
    span_id: `sp_${sha(traceId + 'root').slice(0, 10)}`,
    parent_span_id: null,
    name: 'studio-chat',
    entity_type: 'agent_run',
    status: 'completed',
    start_offset_ms: 0,
    duration_ms: durationMs,
    tokens: totalTokens,
    cost_usd: costUsd,
    input: { messages: [{ role: 'user', content: message }] },
    output: { text: reply },
    output_parsed: { status: 'completed', text: reply },
    children: [],
  };
  const modelSpan = {
    span_id: `sp_${sha(traceId + 'model').slice(0, 10)}`,
    parent_span_id: rootSpan.span_id,
    name: 'model_generate',
    entity_type: 'model',
    status: 'completed',
    start_offset_ms: 12,
    duration_ms: round(Math.max(60, durationMs * 0.7), 1),
    tokens: totalTokens,
    cost_usd: costUsd,
    model: resolvedModel,
    input: { messages: [{ role: 'user', content: message }] },
    output: { content: reply },
    output_parsed: { model: resolvedModel, content: reply, usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, cached_prompt_tokens: 0, reasoning_tokens: 0, total_tokens: totalTokens, cost_usd: costUsd } },
    children: [],
  };
  modelSpan.output_json = modelSpan.output_parsed;
  rootSpan.children.push(modelSpan);
  if (workspaceTools) {
    rootSpan.children.push({
      span_id: `sp_${sha(traceId + 'tool').slice(0, 10)}`,
      parent_span_id: rootSpan.span_id,
      name: 'search_kb',
      entity_type: 'tool',
      status: 'completed',
      start_offset_ms: 20,
      duration_ms: 110,
      tokens: 0,
      cost_usd: 0,
      input: { query: message.slice(0, 60) },
      output: { matches: 3 },
      output_parsed: { matches: 3 },
      children: [],
    });
  }
  const flat = [rootSpan, ...rootSpan.children];
  return {
    trace_id: traceId,
    agent_name: 'studio-chat',
    name: 'studio-chat',
    status: 'completed',
    start_time: round(start, 3),
    end_time: round(end, 3),
    duration_ms: durationMs,
    latency_ms: durationMs,
    ttft_ms: 48,
    total_tokens: totalTokens,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    cost_usd: costUsd,
    span_count: flat.length,
    input_prompt: message,
    output_preview: reply.slice(0, 280),
    final_output: reply,
    model: resolvedModel,
    tags: ['studio', 'chat', provider || 'mock'],
    session_id: sessionId,
    checkpoint: null,
    scores: [],
    spans: flat,
    span_tree: [rootSpan],
    session_messages: null,
    metadata: { provider: provider || 'mock', skill_id: skillId || null, origin: 'studio' },
    extra: {},
  };
}

function recordChat({ message, reply, sessionId, provider, model, start, end, workspaceTools, skillId }) {
  const traceId = uid();
  const trace = makeChatTrace({ message, reply, sessionId, provider, model, start, end, workspaceTools, skillId, traceId });
  traces.unshift(trace);
  traceDetails.set(traceId, trace);
  let session = sessions.get(sessionId);
  if (!session) {
    session = {
      summary: { session_id: sessionId, title: message.slice(0, 70), message_count: 0, created_at: start, updated_at: end },
      messages: [],
      traceIds: [],
    };
    sessions.set(sessionId, session);
  }
  session.messages.push({ role: 'user', content: message, created_at: start, trace_id: traceId });
  session.messages.push({ role: 'assistant', content: reply, created_at: end, trace_id: traceId });
  session.traceIds.push(traceId);
  session.summary.message_count = session.messages.length;
  session.summary.updated_at = end;
  trace.session_messages = session.messages.filter((m) => m.trace_id === traceId);
  return trace;
}

function finalizeStreamingTrace({ message, reply, sessionId, provider, model, start, workspaceTools, skillId }) {
  return recordChat({ message, reply, sessionId, provider, model, start, end: Date.now() / 1000, workspaceTools, skillId });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Ish-Key',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  const method = req.method || 'GET';
  const query = Object.fromEntries(url.searchParams.entries());

  // Auth: any non-empty key is accepted.
  const key = req.headers['x-ish-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (pathname.startsWith('/api/') && !key) {
    sendJson(res, 401, { error: 'Missing API key. Send X-Ish-Key or Authorization: Bearer <key>.' });
    return;
  }

  try {
    /* status / health */
    if (pathname === '/api/status' && method === 'GET') {
      return sendJson(res, 200, { status: 'ok', version: '0.2.0-mock', storage: 'sqlite-wal', auth: 'api-key' });
    }
    if (pathname === '/metrics' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ish_traces_total ' + traces.length + '\n');
      return;
    }

    /* traces */
    if (pathname === '/api/traces' && method === 'GET') {
      return sendJson(res, 200, listTraces(query));
    }
    let m = pathname.match(/^\/api\/traces\/([^/]+)\/scores$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const trace = traceDetails.get(id);
      if (!trace) return sendJson(res, 404, { error: 'Trace not found' });
      if (method === 'GET') return sendJson(res, 200, { scores: trace.scores ?? [] });
      if (method === 'POST') {
        const body = await readBody(req);
        if (!body.name) return sendJson(res, 400, { error: 'Score name is required' });
        const score = {
          score_id: uid(),
          name: String(body.name),
          value: body.value,
          comment: body.comment || undefined,
          source: body.source || 'studio',
          created_at: NOW,
        };
        trace.scores = [...(trace.scores ?? []), score];
        appendAudit('studio', 'score.create', 'score', { trace_id: id, name: score.name, value: score.value });
        return sendJson(res, 201, { score, scores: trace.scores });
      }
    }
    m = pathname.match(/^\/api\/traces\/([^/]+)$/);
    if (m && method === 'GET') {
      const id = decodeURIComponent(m[1]);
      const trace = traceDetails.get(id);
      if (!trace) return sendJson(res, 404, { error: 'Trace not found' });
      return sendJson(res, 200, { trace });
    }

    /* analytics */
    if (pathname === '/api/analytics' && method === 'GET') {
      const startAfter = query.start_after ? Number(query.start_after) : undefined;
      const startBefore = query.start_before ? Number(query.start_before) : undefined;
      return sendJson(res, 200, computeAnalytics(startAfter, startBefore));
    }

    /* sessions */
    if (pathname === '/api/sessions' && method === 'GET') {
      const list = [...sessions.values()].map((s) => s.summary).sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0));
      return sendJson(res, 200, { sessions: list });
    }
    m = pathname.match(/^\/api\/sessions\/([^/]+)\/fork$/);
    if (m && method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const session = sessions.get(id);
      if (!session) return sendJson(res, 404, { error: 'Session not found' });
      const forkId = `sess_${uid().slice(0, 12)}`;
      const now = NOW;
      const messages = session.messages.map((msg) => ({ ...msg, content: msg.content, trace_id: undefined }));
      const fork = {
        summary: { session_id: forkId, title: `Fork of ${id.slice(0, 12)}`, message_count: messages.length, created_at: now, updated_at: now },
        messages,
        traceIds: [...(session.traceIds ?? [])],
      };
      sessions.set(forkId, fork);
      appendAudit('studio', 'session.fork', 'session', { source: id, fork: forkId });
      return sendJson(res, 200, { session_id: forkId });
    }
    m = pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (m && method === 'GET') {
      const id = decodeURIComponent(m[1]);
      const session = sessions.get(id);
      if (!session) return sendJson(res, 404, { error: 'Session not found' });
      const linked = (session.traceIds ?? []).map((tid) => traceDetails.get(tid)).filter(Boolean).map(traceSummary);
      return sendJson(res, 200, { session_id: id, messages: session.messages, traces: linked });
    }

    /* chat */
    if ((pathname === '/api/chat' || pathname === '/api/chat/stream') && method === 'POST') {
      const body = await readBody(req);
      const messageText = String(body.message || '').trim();
      if (!messageText) return sendJson(res, 400, { error: 'message is required' });
      const reply = assistantReply(messageText, { provider: body.provider });
      const sessionId = body.session_id || `sess_${uid().slice(0, 12)}`;
      const start = NOW;
      if (pathname === '/api/chat') {
        const trace = recordChat({ message: messageText, reply, sessionId, provider: body.provider, model: body.model, start, end: Date.now() / 1000, workspaceTools: body.workspace_tools, skillId: body.skill_id });
        return sendJson(res, 200, { trace_id: trace.trace_id, session_id: sessionId, content: reply, usage: { total_tokens: trace.total_tokens, prompt_tokens: trace.prompt_tokens, completion_tokens: trace.completion_tokens } });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      const writeEvent = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      if (body.workspace_tools) {
        writeEvent('tool', { event_type: 'tool', data: { tool: 'search_kb', args: { query: messageText.slice(0, 60) }, result: { matches: 3 } } });
        await sleep(30);
      }
      const chunks = reply.match(/\S+\s*/g) ?? [reply];
      for (const chunk of chunks) {
        if (res.destroyed) return;
        writeEvent('token', { event_type: 'token', data: { text: chunk } });
        await sleep(12);
      }
      const trace = finalizeStreamingTrace({ message: messageText, reply, sessionId, provider: body.provider, model: body.model, start, workspaceTools: body.workspace_tools, skillId: body.skill_id });
      writeEvent('done', {
        event_type: 'done',
        trace_id: trace.trace_id,
        session_id: sessionId,
        content: reply,
        data: { trace_id: trace.trace_id, session_id: sessionId, content: reply, usage: { prompt_tokens: trace.prompt_tokens, completion_tokens: trace.completion_tokens, total_tokens: trace.total_tokens } },
      });
      res.end();
      return;
    }

    /* decide */
    if (pathname === '/api/decide' && method === 'POST') {
      const body = await readBody(req);
      const result = decideReply(body);
      await sleep(60);
      return sendJson(res, 200, result);
    }

    /* evaluations */
    if (pathname === '/api/evaluations' && method === 'GET') {
      return sendJson(res, 200, { runs: evaluationRuns.map(({ artifact, input_sha256, report_sha256, ...run }) => run), agent_metrics: evaluationAgentMetrics });
    }
    m = pathname.match(/^\/api\/evaluations\/([^/]+)$/);
    if (m && method === 'GET') {
      const run = evaluationRuns.find((r) => r.run_id === decodeURIComponent(m[1]));
      if (!run) return sendJson(res, 404, { error: 'Evaluation run not found' });
      return sendJson(res, 200, { run });
    }

    /* workflows */
    if (pathname === '/api/workflows' && method === 'GET') {
      const steps = [];
      for (const wf of workflowStore.values()) steps.push(...wf.steps);
      steps.sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
      return sendJson(res, 200, { workflows: steps });
    }
    m = pathname.match(/^\/api\/workflows\/([^/]+)$/);
    if (m && method === 'GET') {
      const wf = workflowStore.get(decodeURIComponent(m[1]));
      if (!wf) return sendJson(res, 404, { error: 'Workflow not found' });
      return sendJson(res, 200, wf);
    }

    /* checkpoints */
    if (pathname === '/api/checkpoints' && method === 'GET') {
      return sendJson(res, 200, { checkpoints });
    }
    m = pathname.match(/^\/api\/checkpoints\/([^/]+)$/);
    if (m && method === 'GET') {
      const cp = checkpoints.find((c) => c.run_id === decodeURIComponent(m[1]));
      if (!cp) return sendJson(res, 404, { error: 'Checkpoint not found' });
      return sendJson(res, 200, { checkpoint: cp });
    }

    /* side effects */
    if (pathname === '/api/side-effects' && method === 'GET') {
      return sendJson(res, 200, { intents: sideEffects });
    }
    m = pathname.match(/^\/api\/side-effects\/([^/]+)\/reconcile$/);
    if (m && method === 'POST') {
      const intent = sideEffects.find((s) => s.intent_id === decodeURIComponent(m[1]));
      if (!intent) return sendJson(res, 404, { error: 'Side-effect intent not found' });
      const body = await readBody(req);
      intent.status = body.status || 'reconciled';
      appendAudit('studio', 'side_effect.reconcile', 'side-effect', { intent_id: intent.intent_id, status: intent.status });
      return sendJson(res, 200, { intent });
    }

    /* approvals */
    if (pathname === '/api/approvals' && method === 'GET') {
      return sendJson(res, 200, { approvals });
    }
    m = pathname.match(/^\/api\/approvals\/([^/]+)\/resolve$/);
    if (m && method === 'POST') {
      const approval = approvals.find((a) => a.snapshot_id === decodeURIComponent(m[1]));
      if (!approval) return sendJson(res, 404, { error: 'Approval not found' });
      if (approval.status !== 'pending') return sendJson(res, 409, { error: 'Approval is already resolved' });
      const body = await readBody(req);
      const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : null;
      if (!decision) return sendJson(res, 400, { error: 'decision must be approve or reject' });
      const note = String(body.note || '').trim();
      if (!note) return sendJson(res, 400, { error: 'A reviewer note is required' });
      approval.status = decision === 'approve' ? 'approved' : 'rejected';
      approval.revision = (approval.revision ?? 1) + 1;
      approval.updated_at = NOW;
      approval.resolution = { decision, note, at: NOW };
      appendAudit('studio', decision === 'approve' ? 'approval.approved' : 'approval.rejected', 'approval', { snapshot_id: approval.snapshot_id, note });
      return sendJson(res, 200, { approval });
    }
    m = pathname.match(/^\/api\/approvals\/([^/]+)$/);
    if (m && method === 'GET') {
      const approval = approvals.find((a) => a.snapshot_id === decodeURIComponent(m[1]));
      if (!approval) return sendJson(res, 404, { error: 'Approval not found' });
      return sendJson(res, 200, { approval });
    }

    /* blackboard */
    if (pathname === '/api/blackboard') {
      if (method === 'GET') {
        const search = (query.search || '').toLowerCase();
        const entries = [...blackboard.entries()]
          .map(([key, entry]) => ({ key, ...entry }))
          .filter((entry) => !search || entry.key.toLowerCase().includes(search) || JSON.stringify(entry.value).toLowerCase().includes(search));
        return sendJson(res, 200, { entries });
      }
      if (method === 'POST') {
        const body = await readBody(req);
        const entryKey = String(body.key || '').trim();
        if (!entryKey) return sendJson(res, 400, { error: 'key is required' });
        if (!('value' in body)) return sendJson(res, 400, { error: 'value is required' });
        const existing = blackboard.get(entryKey);
        const expected = body.expected_rev;
        if (expected != null) {
          const current = existing?.revision ?? 0;
          if (Number(expected) !== current) {
            return sendJson(res, 409, { error: `Revision conflict: expected rev ${expected}, current rev is ${current}. Reload and merge your change.` });
          }
        }
        const entry = { value: body.value, revision: (existing?.revision ?? 0) + 1, author: body.author || 'studio', timestamp: NOW };
        blackboard.set(entryKey, entry);
        appendAudit(body.author || 'studio', 'blackboard.write', 'blackboard', { key: entryKey, revision: entry.revision });
        return sendJson(res, 200, { entry: { key: entryKey, ...entry } });
      }
      if (method === 'DELETE') {
        const entryKey = query.key || '';
        if (!blackboard.has(entryKey)) return sendJson(res, 404, { error: 'Blackboard key not found' });
        blackboard.delete(entryKey);
        appendAudit('studio', 'blackboard.delete', 'blackboard', { key: entryKey });
        return sendJson(res, 200, { deleted: true, key: entryKey });
      }
    }

    /* skills */
    if (pathname === '/api/skills' && method === 'GET') {
      return sendJson(res, 200, { skills });
    }
    if (pathname === '/api/skills' && method === 'POST') {
      const body = await readBody(req);
      const skillId = String(body.id || '').trim();
      if (!skillId || !body.name || !body.prompt) return sendJson(res, 400, { error: 'id, name, and prompt are required' });
      if (skills.some((s) => s.id === skillId)) return sendJson(res, 409, { error: 'A skill with this id already exists' });
      const skill = { id: skillId, name: String(body.name), description: body.description || '', prompt: String(body.prompt), created_at: NOW, updated_at: NOW };
      skills.unshift(skill);
      skillRevisions.set(skillId, [{ revision_id: `rev_${uid().slice(0, 10)}`, version: 'v1', name: skill.name, description: skill.description, prompt: skill.prompt, created_at: NOW, message: 'Initial version' }]);
      appendAudit('studio', 'skill.create', 'skill', { id: skillId });
      return sendJson(res, 201, { skill });
    }
    if (pathname === '/api/skills/commit' && method === 'POST') {
      const body = await readBody(req);
      appendAudit('studio', 'skill.commit', 'skill', { id: body.skill_id ?? body.id ?? null });
      return sendJson(res, 200, { ok: true });
    }
    m = pathname.match(/^\/api\/skills\/([^/]+)\/revisions$/);
    if (m && method === 'GET') {
      const skill = skills.find((s) => s.id === decodeURIComponent(m[1]));
      if (!skill) return sendJson(res, 404, { error: 'Skill not found' });
      return sendJson(res, 200, { revisions: skillRevisions.get(skill.id) ?? [] });
    }
    m = pathname.match(/^\/api\/skills\/([^/]+)\/rollback$/);
    if (m && method === 'POST') {
      const skill = skills.find((s) => s.id === decodeURIComponent(m[1]));
      if (!skill) return sendJson(res, 404, { error: 'Skill not found' });
      const body = await readBody(req);
      const revisions = skillRevisions.get(skill.id) ?? [];
      const target = revisions.find((r) => r.revision_id === body.revision_id);
      if (!target) return sendJson(res, 404, { error: 'Revision not found' });
      const before = { name: skill.name, description: skill.description, prompt: skill.prompt };
      revisions.unshift({ revision_id: `rev_${uid().slice(0, 10)}`, version: `v${revisions.length + 1}`, name: skill.name, description: skill.description, prompt: skill.prompt, created_at: NOW, message: 'Before rollback' });
      skill.name = target.name ?? skill.name;
      skill.description = target.description ?? skill.description;
      skill.prompt = target.prompt ?? skill.prompt;
      skill.updated_at = NOW;
      skillRevisions.set(skill.id, revisions);
      appendAudit('studio', 'skill.rollback', 'skill', { id: skill.id, target: target.revision_id, before });
      return sendJson(res, 200, { skill });
    }
    m = pathname.match(/^\/api\/skills\/([^/]+)$/);
    if (m) {
      const skill = skills.find((s) => s.id === decodeURIComponent(m[1]));
      if (!skill) return sendJson(res, 404, { error: 'Skill not found' });
      if (method === 'GET') return sendJson(res, 200, { skill });
      if (method === 'PUT') {
        const body = await readBody(req);
        const revisions = skillRevisions.get(skill.id) ?? [];
        revisions.unshift({ revision_id: `rev_${uid().slice(0, 10)}`, version: `v${revisions.length + 1}`, name: body.name ?? skill.name, description: body.description ?? skill.description, prompt: body.prompt ?? skill.prompt, created_at: NOW, message: body.message || 'Saved from Studio' });
        if (body.name != null) skill.name = body.name;
        if (body.description != null) skill.description = body.description;
        if (body.prompt != null) skill.prompt = body.prompt;
        skill.updated_at = NOW;
        skillRevisions.set(skill.id, revisions);
        appendAudit('studio', 'skill.update', 'skill', { id: skill.id });
        return sendJson(res, 200, { skill, revision: revisions[0] });
      }
      if (method === 'DELETE') {
        skills.splice(skills.indexOf(skill), 1);
        skillRevisions.delete(skill.id);
        appendAudit('studio', 'skill.delete', 'skill', { id: skill.id });
        return sendJson(res, 200, { deleted: true });
      }
    }

    /* api keys */
    if (pathname === '/api/auth/keys' && method === 'GET') {
      return sendJson(res, 200, { keys: apiKeys });
    }
    if (pathname === '/api/auth/keys' && method === 'POST') {
      const body = await readBody(req);
      if (!body.name) return sendJson(res, 400, { error: 'name is required' });
      const secret = `ish_${crypto.randomBytes(16).toString('hex')}`;
      const prefix = secret.slice(0, 12);
      const record = { key_hash_prefix: prefix, name: String(body.name), tenant: body.tenant || 'default', role: body.role || 'developer', created_at: NOW, last_used_at: null, revoked_at: null };
      apiKeys.unshift(record);
      appendAudit('studio', 'key.issued', 'key', { prefix, name: record.name, tenant: record.tenant });
      return sendJson(res, 201, { key: secret, ...record });
    }
    m = pathname.match(/^\/api\/auth\/keys\/([^/]+)$/);
    if (m && method === 'DELETE') {
      const record = apiKeys.find((k) => k.key_hash_prefix === decodeURIComponent(m[1]));
      if (!record) return sendJson(res, 404, { error: 'API key not found' });
      if (!record.revoked_at) record.revoked_at = NOW;
      appendAudit('studio', 'key.revoked', 'key', { prefix: record.key_hash_prefix });
      return sendJson(res, 200, { revoked: true, key_hash_prefix: record.key_hash_prefix });
    }

    /* audit */
    if (pathname === '/api/audit' && method === 'GET') {
      const limit = Math.min(500, Number(query.limit || 200));
      return sendJson(res, 200, { entries: [...auditLog].reverse().slice(0, limit), total: auditLog.length });
    }

    /* quotas */
    if (pathname === '/api/tenants/quotas' && method === 'GET') {
      return sendJson(res, 200, { quotas });
    }
    if (pathname === '/api/tenants/quotas' && method === 'POST') {
      const body = await readBody(req);
      const tenant = String(body.tenant || '').trim();
      if (!tenant) return sendJson(res, 400, { error: 'tenant is required' });
      const numeric = (value) => (value === '' || value == null || Number.isNaN(Number(value)) ? undefined : Number(value));
      let quota = quotas.find((q) => q.tenant === tenant);
      const next = {
        tenant,
        max_traces: numeric(body.max_traces),
        max_tokens: numeric(body.max_tokens),
        max_cost_usd: numeric(body.max_cost_usd),
        max_requests_per_minute: numeric(body.max_requests_per_minute),
        used_traces: quota?.used_traces ?? 0,
        used_tokens: quota?.used_tokens ?? 0,
        used_cost_usd: quota?.used_cost_usd ?? 0,
        used_requests_per_minute: quota?.used_requests_per_minute ?? 0,
      };
      if (quota) Object.assign(quota, next);
      else {
        quota = next;
        quotas.push(quota);
      }
      appendAudit('studio', 'quota.update', 'quota', { tenant });
      return sendJson(res, 200, { quota });
    }

    /* policy mask tester */
    if (pathname === '/api/policy/test-mask' && method === 'POST') {
      const body = await readBody(req);
      const text = String(body.text ?? '');
      const defaults = [
        { name: 'email', pattern: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', flags: 'g', replacement: '[EMAIL]' },
        { name: 'phone', pattern: '(?:\\+?\\d{1,3}[-.\\s]?)?\\(?\\d{3}\\)?[-.\\s]?\\d{3}[-.\\s]?\\d{4}\\b', flags: 'g', replacement: '[PHONE]' },
        { name: 'api_key', pattern: '\\b(?:sk|pk|ish)[-_][A-Za-z0-9_-]{8,}\\b', flags: 'g', replacement: '[SECRET]' },
        { name: 'card', pattern: '\\b(?:\\d[ -]?){13,16}\\b', flags: 'g', replacement: '[CARD]' },
      ];
      const custom = Array.isArray(body.patterns)
        ? body.patterns.filter((p) => p && p.pattern).map((p, i) => ({ name: p.name || `custom_${i + 1}`, pattern: String(p.pattern), flags: 'g', replacement: p.replacement || '[REDACTED]' }))
        : [];
      let masked = text;
      const matches = [];
      for (const spec of [...defaults, ...custom]) {
        let regex;
        try {
          regex = new RegExp(spec.pattern, spec.flags);
        } catch (err) {
          return sendJson(res, 400, { error: `Invalid pattern for ${spec.name}: ${err.message}` });
        }
        masked = masked.replace(regex, (match, offset) => {
          matches.push({ name: spec.name, pattern: spec.pattern, match, start: offset, end: offset + match.length });
          return spec.replacement;
        });
      }
      return sendJson(res, 200, { masked, matches });
    }

    if (pathname === '/api/blobs' && method === 'GET') {
      return sendJson(res, 200, { handle: query.handle || '', content_type: 'application/json', data: { note: 'Mock blob' } });
    }
    if (pathname === '/api/sandbox' && method === 'GET') {
      return sendJson(res, 200, { enabled: true, runtime: 'browser-preview', limits: { memory_mb: 512, timeout_ms: 5000 } });
    }

    sendJson(res, 404, { error: `No mock route for ${method} ${pathname}` });
  } catch (err) {
    console.error('[mock] error', err);
    if (!res.headersSent) sendJson(res, 500, { error: err instanceof Error ? err.message : 'Mock server error' });
    else res.end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock] ish-server 0.2.0 mock listening on http://127.0.0.1:${PORT}`);
  console.log(`[mock] seeded ${traces.length} traces, ${sessions.size} sessions, ${evaluationRuns.length} evaluation runs`);
});
