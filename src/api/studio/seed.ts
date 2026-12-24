/**
 * Starter content for Studio-owned resources (datasets, prompts, evaluators,
 * dashboards, queues, ...). Loads once per browser; it never touches
 * ish-server data except for optional annotation-queue trace references.
 */
import {
  alertsRepo,
  automationsRepo,
  dashboardsRepo,
  datasetsRepo,
  evaluatorsRepo,
  examplesRepo,
  experimentsRepo,
  modelConfigsRepo,
  promptCommitsRepo,
  promptsRepo,
  queueItemsRepo,
  queuesRepo,
  savedViewsRepo,
  settingsRepo,
} from './repos';
import type {
  AlertRule,
  AnnotationQueue,
  AutomationRule,
  Dashboard,
  Dataset,
  Evaluator,
  Example,
  Experiment,
  ExperimentExampleResult,
  ModelConfig,
  Prompt,
  PromptCommit,
  PromptMessage,
  QueueItem,
  RubricField,
  SavedView,
} from './types';

const DAY = 86_400_000;

export async function isStarterSeeded(): Promise<boolean> {
  const setting = await settingsRepo.get('starter');
  return Boolean(setting);
}

/** Load sample content into the Studio stores. */
export async function seedStarterData(options: { traceIds?: string[]; force?: boolean } = {}): Promise<void> {
  const existing = await settingsRepo.get('starter');
  if (existing && !options.force) return;
  const now = Date.now();

  /* ------------------------------ Prompts ------------------------------- */
  const replySystem =
    'You are a calm, precise support agent for an online store. Resolve the customer issue in three sentences or fewer.';
  const replyUser = 'Customer: {customer_name}\nOrder context:\n{context}\n\nMessage: {input}';
  const replyMessagesV1: PromptMessage[] = [
    { role: 'system', content: replySystem },
    { role: 'user', content: replyUser },
  ];
  const replyMessagesV2: PromptMessage[] = [
    { role: 'system', content: `${replySystem} Never promise refunds you cannot verify.` },
    { role: 'user', content: replyUser },
  ];
  const replyMessagesV3: PromptMessage[] = [
    {
      role: 'system',
      content: `${replySystem} Never promise refunds you cannot verify. Always end with the concrete next step.`,
    },
    { role: 'user', content: replyUser },
  ];
  const triageTemplateV1 =
    'Classify the support ticket into one of: billing, shipping, returns, technical, account.\n\nTicket: {input}\n\nRespond with JSON: {"category": "...", "priority": "low|normal|high|urgent", "summary": "..."}';
  const triageTemplateV2 = `${triageTemplateV1}\nKeep the summary under 20 words.`;
  const sqlMessages: PromptMessage[] = [
    {
      role: 'system',
      content:
        'You translate business questions into a single read-only SQLite SELECT statement. Return SQL in one fenced block, then one sentence that explains it.',
    },
    { role: 'user', content: 'Schema:\n{context}\n\nQuestion: {question}' },
  ];
  const briefTemplate =
    'Write a short research brief about {topic} for a {language}-speaking executive audience. List three findings and one risk.';

  const vars = (messages: PromptMessage[], template: string) => {
    const names = new Set<string>();
    const re = /\{\{\s*([a-zA-Z_][\w.-]*)\s*\}\}|\{\s*([a-zA-Z_][\w.-]*)\s*\}/g;
    for (const text of [...messages.map((m) => m.content), template]) {
      for (const match of text.matchAll(re)) {
        const name = match[1] ?? match[2];
        if (name) names.add(name);
      }
    }
    return [...names];
  };

  const prompts: Prompt[] = [
    {
      id: 'prompt_support_reply',
      name: 'support-reply',
      description: 'Customer support reply grounded in order context.',
      type: 'chat',
      messages: replyMessagesV3,
      template: '',
      variables: vars(replyMessagesV3, ''),
      tags: ['support', 'customer-facing'],
      productionCommitId: 'pc_support_v3',
      stagingCommitId: 'pc_support_v2',
      createdAt: now - 21 * DAY,
      updatedAt: now - 2 * DAY,
    },
    {
      id: 'prompt_ticket_triage',
      name: 'ticket-triage',
      description: 'Classifies a ticket and returns structured JSON.',
      type: 'completion',
      messages: [],
      template: triageTemplateV2,
      variables: vars([], triageTemplateV2),
      tags: ['support', 'classification', 'json'],
      productionCommitId: 'pc_triage_v2',
      stagingCommitId: 'pc_triage_v1',
      createdAt: now - 18 * DAY,
      updatedAt: now - 5 * DAY,
    },
    {
      id: 'prompt_sql_answer',
      name: 'sql-answer',
      description: 'Turns a business question into a read-only SQL query.',
      type: 'chat',
      messages: sqlMessages,
      template: '',
      variables: vars(sqlMessages, ''),
      tags: ['analytics', 'sql'],
      productionCommitId: null,
      stagingCommitId: 'pc_sql_v1',
      createdAt: now - 9 * DAY,
      updatedAt: now - 3 * DAY,
    },
    {
      id: 'prompt_research_brief',
      name: 'research-brief',
      description: 'Short executive brief on a topic.',
      type: 'completion',
      messages: [],
      template: briefTemplate,
      variables: vars([], briefTemplate),
      tags: ['research', 'writing'],
      productionCommitId: 'pc_brief_v1',
      stagingCommitId: null,
      createdAt: now - 12 * DAY,
      updatedAt: now - 12 * DAY,
    },
  ];

  const commit = (
    id: string,
    promptId: string,
    version: number,
    type: 'chat' | 'completion',
    messages: PromptMessage[],
    template: string,
    tags: string[],
    message: string,
    createdAt: number,
  ): PromptCommit => ({
    id,
    promptId,
    version,
    type,
    messages,
    template,
    variables: vars(messages, template),
    tags,
    message,
    author: 'studio',
    createdAt,
  });

  const commits: PromptCommit[] = [
    commit('pc_support_v1', 'prompt_support_reply', 1, 'chat', replyMessagesV1, '', ['support'], 'Initial prompt', now - 21 * DAY),
    commit('pc_support_v2', 'prompt_support_reply', 2, 'chat', replyMessagesV2, '', ['support'], 'Forbid unverified refund promises', now - 8 * DAY),
    commit('pc_support_v3', 'prompt_support_reply', 3, 'chat', replyMessagesV3, '', ['support', 'customer-facing'], 'Require a concrete next step', now - 2 * DAY),
    commit('pc_triage_v1', 'prompt_ticket_triage', 1, 'completion', [], triageTemplateV1, ['support', 'classification'], 'Initial triage prompt', now - 18 * DAY),
    commit('pc_triage_v2', 'prompt_ticket_triage', 2, 'completion', [], triageTemplateV2, ['support', 'json'], 'Limit summary length', now - 5 * DAY),
    commit('pc_sql_v1', 'prompt_sql_answer', 1, 'chat', sqlMessages, '', ['analytics', 'sql'], 'First draft', now - 3 * DAY),
    commit('pc_brief_v1', 'prompt_research_brief', 1, 'completion', [], briefTemplate, ['research'], 'Initial brief prompt', now - 12 * DAY),
  ];

  /* ------------------------------ Datasets ------------------------------ */
  const datasets: Dataset[] = [
    {
      id: 'ds_support_qa',
      name: 'Support QA golden set',
      description: 'Reviewed customer questions with ideal replies and order context.',
      kind: 'chat',
      schema: JSON.stringify({ type: 'object', properties: { input: { type: 'string' }, context: { type: 'string' } }, required: ['input'] }),
      splits: ['train', 'test', 'eval'],
      createdAt: now - 14 * DAY,
      updatedAt: now - 1 * DAY,
    },
    {
      id: 'ds_sql_eval',
      name: 'Analytics SQL eval',
      description: 'Business questions paired with reference SQLite queries.',
      kind: 'llm',
      splits: ['test', 'eval'],
      createdAt: now - 10 * DAY,
      updatedAt: now - 2 * DAY,
    },
    {
      id: 'ds_ticket_triage',
      name: 'Ticket triage set',
      description: 'Tickets labelled with category, priority, and a short summary.',
      kind: 'chat',
      splits: ['train', 'test'],
      createdAt: now - 7 * DAY,
      updatedAt: now - 7 * DAY,
    },
  ];

  const orderSchema =
    'CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_email TEXT, status TEXT, total_cents INTEGER, created_at TEXT);\nCREATE TABLE order_items (order_id INTEGER, sku TEXT, quantity INTEGER);';

  const example = (
    id: string,
    datasetId: string,
    split: string,
    inputs: Record<string, unknown>,
    outputs: Record<string, unknown>,
    daysAgo: number,
  ): Example => ({ id, datasetId, split, inputs, outputs, createdAt: now - daysAgo * DAY });

  const examples: Example[] = [
    example(
      'ex_support_1',
      'ds_support_qa',
      'test',
      {
        input: 'My order #58231 arrived with a cracked screen. Can I get a replacement?',
        customer_name: 'Maya',
        context: 'Order #58231 delivered 2026-12-18. Item: Aurora 14" laptop. Replacement window: 30 days from delivery. Status: delivered.',
      },
      {
        output:
          "I'm sorry your laptop arrived with a cracked screen. Order #58231 is within its 30-day replacement window, so I've started a replacement request. You'll get a confirmation email with the return label within one business day.",
      },
      12,
    ),
    example(
      'ex_support_2',
      'ds_support_qa',
      'test',
      {
        input: "I want to return the jacket from order #58104. It's too small.",
        customer_name: 'Liam',
        context: 'Order #58104 delivered 2026-12-16. Item: Trail jacket, size M. Return window: 30 days. Refund method: original payment.',
      },
      {
        output:
          "You can return the size M Trail jacket from order #58104 within the 30-day window. I've opened the return and you'll receive the prepaid label by email. The refund goes back to your original payment method after the item is scanned.",
      },
      12,
    ),
    example(
      'ex_support_3',
      'ds_support_qa',
      'test',
      {
        input: 'The grinder stopped working after two weeks. What are my options?',
        customer_name: 'Priya',
        context: 'Order #57790 delivered 2026-12-02. Item: Espresso grinder. Warranty: 24 months. Support plan: none.',
      },
      {
        output:
          "I'm sorry the espresso grinder from order #57790 stopped working. It is covered by the 24-month warranty, so I've opened a warranty claim for you. Our warranty team will reply within two business days with the next step.",
      },
      11,
    ),
    example(
      'ex_support_4',
      'ds_support_qa',
      'eval',
      {
        input: 'Where is my package? It was due yesterday.',
        customer_name: 'Noah',
        context: 'Order #58310 is in transit. Carrier: DHL. Estimated delivery: 2026-12-22.',
      },
      {
        output:
          'Your order #58310 is still in transit with DHL and the current estimate is 2026-12-22. I have added a delivery note to your order for the carrier. You will get a tracking update by email as soon as the package moves.',
      },
      9,
    ),
    example(
      'ex_support_5',
      'ds_support_qa',
      'eval',
      {
        input: 'Can I swap these shoes for a size 9?',
        customer_name: 'Sofia',
        context: 'Order #58220 delivered 2026-12-19. Item: Running shoes size 8. Exchange window: 30 days. Size 9 in stock.',
      },
      {
        output:
          'Yes, the running shoes from order #58220 can be exchanged for a size 9 within the 30-day window. Size 9 is in stock, so I have started the exchange. Please use the prepaid label from your email to send the size 8 back.',
      },
      8,
    ),
    example(
      'ex_support_6',
      'ds_support_qa',
      'train',
      {
        input: 'Why was I charged $19 today?',
        customer_name: 'Ethan',
        context: 'Subscription: Plus plan, renews 2027-01-05. Last charge: $19 on 2026-12-05.',
      },
      {
        output:
          'The $19 charge on 2026-12-05 is the monthly renewal for your Plus plan. Your next renewal is on 2027-01-05. You can view the receipt and manage the plan from Account → Billing.',
      },
      6,
    ),
    example(
      'ex_sql_1',
      'ds_sql_eval',
      'test',
      { question: 'How many orders were placed in the last 7 days, grouped by day?', context: orderSchema },
      {
        sql: "SELECT date(created_at) AS day, COUNT(*) AS orders\nFROM orders\nWHERE created_at >= datetime('now', '-7 days')\nGROUP BY date(created_at)\nORDER BY day;",
      },
      10,
    ),
    example(
      'ex_sql_2',
      'ds_sql_eval',
      'test',
      { question: 'What are the top 5 SKUs by units sold?', context: orderSchema },
      {
        sql: 'SELECT sku, SUM(quantity) AS units_sold\nFROM order_items\nGROUP BY sku\nORDER BY units_sold DESC\nLIMIT 5;',
      },
      10,
    ),
    example(
      'ex_sql_3',
      'ds_sql_eval',
      'eval',
      { question: 'What share of orders were cancelled, by month?', context: orderSchema },
      {
        sql: "SELECT strftime('%Y-%m', created_at) AS month,\n       ROUND(AVG(CASE WHEN status = 'cancelled' THEN 1.0 ELSE 0.0 END), 3) AS cancelled_share\nFROM orders\nGROUP BY month\nORDER BY month;",
      },
      9,
    ),
    example(
      'ex_sql_4',
      'ds_sql_eval',
      'eval',
      { question: 'Which customers have placed more than one order?', context: orderSchema },
      {
        sql: 'SELECT customer_email, COUNT(*) AS orders\nFROM orders\nGROUP BY customer_email\nHAVING COUNT(*) > 1\nORDER BY orders DESC;',
      },
      8,
    ),
    example(
      'ex_triage_1',
      'ds_ticket_triage',
      'test',
      { input: 'I was charged twice for my November invoice. Please refund the duplicate.' },
      { category: 'billing', priority: 'high', summary: 'Duplicate charge on November invoice' },
      7,
    ),
    example(
      'ex_triage_2',
      'ds_ticket_triage',
      'test',
      { input: 'My login code never arrives and I am locked out of the dashboard.' },
      { category: 'account', priority: 'urgent', summary: 'Locked out; one-time code not delivered' },
      7,
    ),
    example(
      'ex_triage_3',
      'ds_ticket_triage',
      'test',
      { input: 'The mobile app crashes every time I open the reports tab.' },
      { category: 'technical', priority: 'normal', summary: 'Reports tab crashes the mobile app' },
      6,
    ),
    example(
      'ex_triage_4',
      'ds_ticket_triage',
      'train',
      { input: 'Can I change my delivery address before the parcel ships?' },
      { category: 'shipping', priority: 'normal', summary: 'Delivery address change before shipment' },
      6,
    ),
  ];

  /* ----------------------------- Evaluators ----------------------------- */
  const evaluators: Evaluator[] = [
    {
      id: 'ev_correctness',
      name: 'Correctness (LLM judge)',
      type: 'llm',
      description: 'Grades whether the reply is accurate and complete against the reference.',
      config: {
        scoreType: 'numeric',
        scaleMin: 1,
        scaleMax: 5,
        provider: 'mock',
        model: 'gpt-4o-mini',
        prompt:
          'You are grading a customer support reply.\n\nInput: {input}\nReference answer: {reference_output}\nCandidate answer: {output}\n\nScore the candidate from 1 to 5 for accuracy and completeness. Respond with only JSON: {"score": <1-5>, "reasoning": "<one sentence>"}',
      },
      createdAt: now - 14 * DAY,
      updatedAt: now - 14 * DAY,
    },
    {
      id: 'ev_grounded',
      name: 'Grounded (LLM judge)',
      type: 'llm',
      description: 'Checks that the reply uses only facts from the reference and input.',
      config: {
        scoreType: 'boolean',
        prompt:
          'Decide if the candidate answer is grounded in the input and reference answer without inventing facts.\n\nInput: {input}\nReference answer: {reference_output}\nCandidate answer: {output}\n\nRespond with only JSON: {"score": true|false, "reasoning": "<one sentence>"}',
      },
      createdAt: now - 13 * DAY,
      updatedAt: now - 13 * DAY,
    },
    {
      id: 'ev_json_valid',
      name: 'Valid JSON',
      type: 'heuristic',
      description: 'Passes when the output parses as JSON.',
      config: { rule: 'valid_json', target: 'output' },
      createdAt: now - 13 * DAY,
      updatedAt: now - 13 * DAY,
    },
    {
      id: 'ev_latency_budget',
      name: 'Latency under 4s',
      type: 'heuristic',
      description: 'Fails runs slower than 4000 ms.',
      config: { rule: 'latency_max', value: 4000 },
      createdAt: now - 12 * DAY,
      updatedAt: now - 12 * DAY,
    },
    {
      id: 'ev_next_step',
      name: 'Mentions a next step',
      type: 'heuristic',
      description: 'Regex check for a concrete follow-up such as refund, replacement, or email.',
      config: { rule: 'regex', target: 'output', value: 'refund|replacement|email|claim|label|confirm', caseSensitive: false },
      createdAt: now - 11 * DAY,
      updatedAt: now - 11 * DAY,
    },
    {
      id: 'ev_tone_code',
      name: 'Tone guard (code)',
      type: 'code',
      description: 'JavaScript evaluator that rejects discouraged phrases.',
      config: {
        language: 'javascript',
        code: `// Runs in the browser against { input, output, referenceOutput }\nfunction evaluate({ output }) {\n  const text = String(output || '').toLowerCase();\n  const banned = ['as an ai', 'i cannot help', 'you are wrong', 'calm down'];\n  const hit = banned.find((phrase) => text.includes(phrase));\n  return {\n    value: hit ? 0 : 1,\n    passed: !hit,\n    reasoning: hit ? 'Contains discouraged phrase: ' + hit : 'No discouraged phrases found',\n  };\n}`,
      },
      createdAt: now - 10 * DAY,
      updatedAt: now - 10 * DAY,
    },
    {
      id: 'ev_pairwise',
      name: 'Helpfulness (pairwise)',
      type: 'pairwise',
      description: 'Blind A/B judge for reply quality.',
      config: {
        prompt:
          'Compare answer A and answer B for the same customer request. Prefer the answer that is accurate, specific, and concise.\n\nInput: {input}\nAnswer A: {output}\nAnswer B: {candidate_b}\nReference: {reference_output}\n\nRespond with only JSON: {"winner": "A"|"B"|"Tie", "reasoning": "<one sentence>"}',
      },
      createdAt: now - 8 * DAY,
      updatedAt: now - 8 * DAY,
    },
  ];

  /* --------------------------- Model configs ---------------------------- */
  const modelConfigs: ModelConfig[] = [
    { id: 'mc_gpt4o', name: 'GPT-4o', provider: 'openai', model: 'gpt-4o', temperature: 0.2, maxTokens: 2048, notes: 'Default for evaluation judges.', createdAt: now - 20 * DAY },
    { id: 'mc_gpt4o_mini', name: 'GPT-4o mini', provider: 'openai', model: 'gpt-4o-mini', temperature: 0.2, maxTokens: 1024, notes: 'Cheap and fast for triage.', createdAt: now - 20 * DAY },
    { id: 'mc_claude', name: 'Claude 3.7 Sonnet', provider: 'anthropic', model: 'claude-3-7-sonnet-latest', temperature: 0.3, maxTokens: 4096, notes: 'Long-form replies and review.', createdAt: now - 16 * DAY },
    { id: 'mc_gemini', name: 'Gemini 2.5 Pro', provider: 'gemini', model: 'gemini-2.5-pro', temperature: 0.2, maxTokens: 4096, notes: '', createdAt: now - 15 * DAY },
    { id: 'mc_mock', name: 'Local mock', provider: 'mock', model: 'mock', temperature: 0.2, notes: 'No external calls; useful for offline demos and tests.', createdAt: now - 21 * DAY },
    { id: 'mc_custom', name: 'Ollama (local)', provider: 'custom', model: 'llama3.1:8b', baseUrl: 'http://127.0.0.1:11434/v1', temperature: 0.2, notes: 'OpenAI-compatible local runtime.', createdAt: now - 4 * DAY },
  ];

  /* ------------------------------ Dashboards ---------------------------- */
  const dashboards: Dashboard[] = [
    {
      id: 'dash_support_ops',
      name: 'Support operations',
      description: 'Daily health of customer-facing agents.',
      widgets: [
        { id: 'w_err', title: 'Error rate over time', template: 'error_rate', metric: 'avg', filters: [], span: 2 },
        { id: 'w_vol', title: 'Trace volume by status', template: 'trace_volume', metric: 'count', filters: [], groupBy: 'status', span: 2 },
        { id: 'w_lat', title: 'Latency by model (P95)', template: 'latency_by_model', metric: 'p95', filters: [], groupBy: 'model', span: 2 },
        { id: 'w_tok', title: 'Token spend', template: 'token_spend', metric: 'sum', filters: [], span: 2 },
        { id: 'w_cost', title: 'Cost by agent', template: 'cost_by_agent', metric: 'sum', filters: [], groupBy: 'agent', span: 2 },
        { id: 'w_fb', title: 'Feedback score trend', template: 'feedback_trends', metric: 'avg', filters: [], span: 2 },
      ],
      createdAt: now - 6 * DAY,
      updatedAt: now - 6 * DAY,
    },
    {
      id: 'dash_prod_health',
      name: 'Production health',
      description: 'Latency quantiles and spend for the production environment.',
      widgets: [
        { id: 'w_q', title: 'Latency quantiles (P50 / P95 / P99)', template: 'latency_quantiles', metric: 'p95', filters: [], span: 4 },
        { id: 'w_spend', title: 'Token spend', template: 'token_spend', metric: 'sum', filters: [], span: 2 },
        { id: 'w_errors', title: 'Error rate over time', template: 'error_rate', metric: 'avg', filters: [], span: 2 },
      ],
      createdAt: now - 3 * DAY,
      updatedAt: now - 3 * DAY,
    },
  ];

  /* -------------------------------- Alerts ------------------------------ */
  const alerts: AlertRule[] = [
    {
      id: 'alert_errors',
      name: 'Error rate spike',
      metric: 'error_rate',
      comparator: '>',
      threshold: 0.08,
      window: '1h',
      channels: { slackWebhookUrl: 'https://hooks.slack.com/services/T00000000/B00000000/XXXX' },
      enabled: true,
      createdAt: now - 5 * DAY,
    },
    {
      id: 'alert_latency',
      name: 'P95 latency budget',
      metric: 'p95_latency_ms',
      comparator: '>',
      threshold: 6000,
      window: '24h',
      channels: { webhookUrl: 'https://alerts.example.internal/hooks/ish' },
      enabled: true,
      createdAt: now - 4 * DAY,
    },
    {
      id: 'alert_cost',
      name: 'Daily cost guard',
      metric: 'total_cost_usd',
      comparator: '>',
      threshold: 25,
      window: '24h',
      channels: { webhookUrl: 'https://alerts.example.internal/hooks/finops' },
      enabled: false,
      createdAt: now - 7 * DAY,
    },
    {
      id: 'alert_feedback',
      name: 'Low satisfaction',
      metric: 'avg_feedback',
      comparator: '<',
      threshold: 3.5,
      window: '7d',
      channels: {},
      enabled: true,
      createdAt: now - 2 * DAY,
    },
  ];

  /* ---------------------------- Annotation ------------------------------ */
  const supportRubric: RubricField[] = [
    { id: 'correctness', name: 'Correctness', type: 'numeric', min: 1, max: 5, required: true, description: 'Accurate and complete answer.' },
    { id: 'tone', name: 'Tone', type: 'categorical', options: ['empathetic', 'neutral', 'too terse', 'defensive'], required: true },
    { id: 'grounded', name: 'Grounded in context', type: 'boolean', required: true, description: 'Uses only facts from the order context.' },
    { id: 'notes', name: 'Reviewer notes', type: 'text' },
  ];
  const pairwiseRubric: RubricField[] = [
    { id: 'preference_strength', name: 'Preference strength', type: 'categorical', options: ['slight', 'clear', 'strong'], required: true },
    { id: 'notes', name: 'Notes', type: 'text' },
  ];
  const queues: AnnotationQueue[] = [
    { id: 'q_support_qa', name: 'Support reply QA', description: 'Human review of recent support replies with corrections fed back to the dataset.', mode: 'single', rubric: supportRubric, createdAt: now - 5 * DAY },
    { id: 'q_pairwise', name: 'Reply A/B: concise vs detailed', description: 'Blind pairwise preference votes between two reply styles.', mode: 'pairwise', blind: true, rubric: pairwiseRubric, createdAt: now - 3 * DAY },
  ];

  const queueItems: QueueItem[] = [
    {
      id: 'qi_pair_1',
      queueId: 'q_pairwise',
      traceId: '',
      status: 'completed',
      addedAt: now - 2 * DAY,
      completedAt: now - 2 * DAY + 3_600_000,
      scores: { preference_strength: 'clear', notes: 'B names the damaged item and gives a concrete next step.' },
      outputs: {
        a: "Thanks for reaching out! Your replacement for order #58231 has been approved. You'll get a return label by email today.",
        b: "I'm sorry your laptop arrived with a cracked screen. Order #58231 is within the 30-day replacement window, so I've started a replacement request. The return label arrives by email within one business day.",
      },
      winner: 'b',
    },
    {
      id: 'qi_pair_2',
      queueId: 'q_pairwise',
      traceId: '',
      status: 'pending',
      addedAt: now - 1 * DAY,
      scores: {},
      outputs: {
        a: "The grinder is covered by its 24-month warranty. I've opened a warranty claim and our team will reply within two business days.",
        b: 'Sorry it stopped working. Have you tried turning it off and on again?',
      },
      winner: null,
    },
    {
      id: 'qi_pair_3',
      queueId: 'q_pairwise',
      traceId: '',
      status: 'pending',
      addedAt: now - 1 * DAY + 60_000,
      scores: {},
      outputs: {
        a: "Your order #58310 is with DHL and the estimate is 2026-12-22. I'll send an updated tracking link when it moves.",
        b: 'Your package is delayed. Please wait 48 hours and contact us again if it has not arrived.',
      },
      winner: null,
    },
  ];

  if (options.traceIds?.length) {
    options.traceIds.slice(0, 5).forEach((traceId, index) => {
      queueItems.push({
        id: `qi_seed_${traceId}`,
        queueId: 'q_support_qa',
        traceId,
        status: 'pending',
        addedAt: now - index * 60_000,
        scores: {},
      });
    });
  }

  /* ------------------------------ Automations --------------------------- */
  const automations: AutomationRule[] = [
    {
      id: 'aut_errors_queue',
      name: 'Route errors to triage queue',
      description: 'Every failed trace is added to the support QA queue for review.',
      target: 'traces',
      filters: [{ key: 'status', op: '=', value: 'error' }],
      samplingRate: 1,
      action: { type: 'add_to_queue', queueId: 'q_support_qa' },
      enabled: true,
      createdAt: now - 4 * DAY,
      executions: [],
    },
    {
      id: 'aut_slow_dataset',
      name: 'Archive slow runs to golden set',
      description: 'Half of slow traces are copied into the support QA dataset.',
      target: 'traces',
      filters: [{ key: 'latency', op: '>', value: '5000' }],
      samplingRate: 0.5,
      action: { type: 'add_to_dataset', datasetId: 'ds_support_qa' },
      enabled: false,
      createdAt: now - 3 * DAY,
      executions: [],
    },
  ];

  /* ------------------------------ Experiments --------------------------- */
  const supportTests = ['ex_support_1', 'ex_support_2', 'ex_support_3'];
  const resultRow = (
    exampleId: string,
    input: string,
    referenceOutput: string,
    outputs: Record<string, { output: string; latencyMs: number; tokens: number; costUsd: number }>,
    scores: Record<string, Record<string, { numeric: number; value: number | boolean | string; reasoning: string }>>,
  ): ExperimentExampleResult => ({
    exampleId,
    input,
    referenceOutput,
    outputs,
    scores: scores as ExperimentExampleResult['scores'],
  });

  const experiments: Experiment[] = [
    {
      id: 'exp_baseline',
      name: 'Baseline — support-reply v2',
      description: 'Starter experiment using the earlier production prompt and GPT-4o mini.',
      datasetId: 'ds_support_qa',
      split: 'test',
      variants: [{ id: 'v1', name: 'support-reply v2 · gpt-4o-mini', provider: 'openai', model: 'gpt-4o-mini', temperature: 0.2, promptId: 'prompt_support_reply', promptCommitId: 'pc_support_v2', promptCommitVersion: 2 }],
      evaluatorIds: ['ev_correctness', 'ev_grounded', 'ev_next_step', 'ev_latency_budget'],
      status: 'completed',
      createdAt: now - 2 * DAY,
      completedAt: now - 2 * DAY + 120_000,
      source: 'studio',
      results: [
        resultRow(
          'ex_support_1',
          'My order #58231 arrived with a cracked screen. Can I get a replacement?',
          "I'm sorry your laptop arrived with a cracked screen. Order #58231 is within its 30-day replacement window, so I've started a replacement request. You'll get a confirmation email with the return label within one business day.",
          { v1: { output: "Sorry about the cracked screen. Your order #58231 may be eligible for a replacement. Please contact support for details.", latencyMs: 2450, tokens: 480, costUsd: 0.0021 } },
          { v1: { ev_correctness: { numeric: 0.75, value: 3, reasoning: 'Mentions replacement but does not confirm it was started.' }, ev_grounded: { numeric: 0, value: false, reasoning: 'Says the order may be eligible instead of using the 30-day window.' }, ev_next_step: { numeric: 0, value: false, reasoning: 'No concrete next step.' }, ev_latency_budget: { numeric: 1, value: true, reasoning: 'Under 4000 ms.' } } },
        ),
        resultRow(
          'ex_support_2',
          "I want to return the jacket from order #58104. It's too small.",
          "You can return the size M Trail jacket from order #58104 within the 30-day window. I've opened the return and you'll receive the prepaid label by email. The refund goes back to your original payment method after the item is scanned.",
          { v1: { output: "You can return the Trail jacket from order #58104. I've opened the return and emailed you a prepaid label. The refund goes to your original payment method once it is scanned.", latencyMs: 2100, tokens: 440, costUsd: 0.0019 } },
          { v1: { ev_correctness: { numeric: 1, value: 5, reasoning: 'Accurate and complete.' }, ev_grounded: { numeric: 1, value: true, reasoning: 'All facts come from the order context.' }, ev_next_step: { numeric: 1, value: true, reasoning: 'Mentions the emailed label.' }, ev_latency_budget: { numeric: 1, value: true, reasoning: 'Under 4000 ms.' } } },
        ),
        resultRow(
          'ex_support_3',
          'The grinder stopped working after two weeks. What are my options?',
          "I'm sorry the espresso grinder from order #57790 stopped working. It is covered by the 24-month warranty, so I've opened a warranty claim for you. Our warranty team will reply within two business days with the next step.",
          { v1: { output: 'The espresso grinder has a 24-month warranty. Please contact the warranty team to open a claim.', latencyMs: 1980, tokens: 430, costUsd: 0.0018 } },
          { v1: { ev_correctness: { numeric: 0.5, value: 2, reasoning: 'Correct warranty term but does not open the claim.' }, ev_grounded: { numeric: 1, value: true, reasoning: 'Grounded in the warranty context.' }, ev_next_step: { numeric: 1, value: true, reasoning: 'Mentions contacting the warranty team.' }, ev_latency_budget: { numeric: 1, value: true, reasoning: 'Under 4000 ms.' } } },
        ),
      ],
    },
    {
      id: 'exp_candidate',
      name: 'Candidate — support-reply v3',
      description: 'Starter experiment with the latest production prompt and GPT-4o.',
      datasetId: 'ds_support_qa',
      split: 'test',
      variants: [{ id: 'v1', name: 'support-reply v3 · gpt-4o', provider: 'openai', model: 'gpt-4o', temperature: 0.2, promptId: 'prompt_support_reply', promptCommitId: 'pc_support_v3', promptCommitVersion: 3 }],
      evaluatorIds: ['ev_correctness', 'ev_grounded', 'ev_next_step', 'ev_latency_budget'],
      status: 'completed',
      createdAt: now - 1 * DAY,
      completedAt: now - 1 * DAY + 150_000,
      source: 'studio',
      results: [
        resultRow(
          'ex_support_1',
          'My order #58231 arrived with a cracked screen. Can I get a replacement?',
          "I'm sorry your laptop arrived with a cracked screen. Order #58231 is within its 30-day replacement window, so I've started a replacement request. You'll get a confirmation email with the return label within one business day.",
          { v1: { output: "I'm sorry your laptop arrived with a cracked screen. Order #58231 is within its 30-day replacement window, so I've started a replacement request. You'll get the return label by email within one business day.", latencyMs: 3120, tokens: 510, costUsd: 0.0084 } },
          { v1: { ev_correctness: { numeric: 1, value: 5, reasoning: 'Matches the reference and confirms the replacement.' }, ev_grounded: { numeric: 1, value: true, reasoning: 'Uses only the delivery and window facts.' }, ev_next_step: { numeric: 1, value: true, reasoning: 'Names the emailed return label.' }, ev_latency_budget: { numeric: 1, value: true, reasoning: 'Under 4000 ms.' } } },
        ),
        resultRow(
          'ex_support_2',
          "I want to return the jacket from order #58104. It's too small.",
          "You can return the size M Trail jacket from order #58104 within the 30-day window. I've opened the return and you'll receive the prepaid label by email. The refund goes back to your original payment method after the item is scanned.",
          { v1: { output: "The size M Trail jacket from order #58104 can be returned within 30 days. I've opened the return and you'll get the prepaid label by email. The refund returns to your original payment method after the scan.", latencyMs: 2870, tokens: 500, costUsd: 0.0079 } },
          { v1: { ev_correctness: { numeric: 1, value: 5, reasoning: 'Accurate and complete.' }, ev_grounded: { numeric: 1, value: true, reasoning: 'Grounded in the return window and refund facts.' }, ev_next_step: { numeric: 1, value: true, reasoning: 'Mentions the emailed label.' }, ev_latency_budget: { numeric: 1, value: true, reasoning: 'Under 4000 ms.' } } },
        ),
        resultRow(
          'ex_support_3',
          'The grinder stopped working after two weeks. What are my options?',
          "I'm sorry the espresso grinder from order #57790 stopped working. It is covered by the 24-month warranty, so I've opened a warranty claim for you. Our warranty team will reply within two business days with the next step.",
          { v1: { output: "I'm sorry the espresso grinder stopped working. Order #57790 is covered by the 24-month warranty, so I've opened a warranty claim. Our team will reply within two business days with the next step.", latencyMs: 3420, tokens: 520, costUsd: 0.0087 } },
          { v1: { ev_correctness: { numeric: 1, value: 5, reasoning: 'Opens the claim and gives the response time.' }, ev_grounded: { numeric: 1, value: true, reasoning: 'All facts come from the context.' }, ev_next_step: { numeric: 1, value: true, reasoning: 'Confirms the two-day reply.' }, ev_latency_budget: { numeric: 1, value: true, reasoning: 'Under 4000 ms.' } } },
        ),
      ],
    },
  ];

  /* ------------------------------ Saved views --------------------------- */
  const savedViews: SavedView[] = [
    { id: 'sv_errors', name: 'Errors', viewMode: 'traces', query: 'status:error', createdAt: now - 6 * DAY },
    { id: 'sv_slow', name: 'Slow traces (>5s)', viewMode: 'traces', query: 'latency:>5s', createdAt: now - 6 * DAY },
    { id: 'sv_negative', name: 'Negative feedback', viewMode: 'traces', query: 'feedback:<0.5', createdAt: now - 5 * DAY },
    { id: 'sv_heavy', name: 'Heavy runs (>10k tokens)', viewMode: 'runs', query: 'tokens:>10k', createdAt: now - 4 * DAY },
  ];

  await Promise.all([
    promptsRepo.bulkPut(prompts),
    promptCommitsRepo.bulkPut(commits),
    datasetsRepo.bulkPut(datasets),
    examplesRepo.bulkPut(examples),
    evaluatorsRepo.bulkPut(evaluators),
    modelConfigsRepo.bulkPut(modelConfigs),
    dashboardsRepo.bulkPut(dashboards),
    alertsRepo.bulkPut(alerts),
    queuesRepo.bulkPut(queues),
    queueItemsRepo.bulkPut(queueItems),
    automationsRepo.bulkPut(automations),
    experimentsRepo.bulkPut(experiments),
    savedViewsRepo.bulkPut(savedViews),
    settingsRepo.put({ id: 'starter', value: { seededAt: now } }),
  ]);
}
