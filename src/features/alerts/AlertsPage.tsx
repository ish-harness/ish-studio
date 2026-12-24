import { useQuery } from '@tanstack/react-query';
import { BellRing, Pencil, Plus, RefreshCw, Send, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import { useRepoList } from '../../api/studio/hooks';
import { alertsRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { AlertRule } from '../../api/studio/types';
import type { TraceSummary } from '../../api/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Switch } from '../../components/ui/Checkbox';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { JsonView } from '../../components/ui/JsonView';
import { PageHeader } from '../../components/ui/PageHeader';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../lib/cn';
import { formatDateTime, rangeToStartAfter, timeAgo } from '../../lib/format';
import { AlertFormDialog } from './AlertFormDialog';
import {
  ALERT_WINDOWS,
  alertChannelLabels,
  buildAlertPayload,
  buildSlackPayload,
  compareValue,
  conditionSentence,
  extractMetric,
  formatMetricValue,
  type AlertWindow,
} from './alertUtils';

type RuleState = 'paused' | 'firing' | 'ok' | 'waiting';

interface TestResult {
  url: string;
  label: string;
  ok: boolean;
  detail: string;
}

export function AlertsPage() {
  const { items: rules, loading } = useRepoList(alertsRepo);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AlertRule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AlertRule | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [testTarget, setTestTarget] = useState<AlertRule | null>(null);
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [testBusy, setTestBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const enabledRules = useMemo(() => rules.filter((rule) => rule.enabled), [rules]);
  const windowNeeded = (window: AlertWindow) => enabledRules.some((rule) => rule.window === window);
  const tracesNeeded = (window: AlertWindow) =>
    enabledRules.some((rule) => rule.window === window && (rule.metric === 'avg_feedback' || rule.metric === 'p95_latency_ms'));

  const analyticsQueries = {
    '1h': useQuery({
      queryKey: ['alerts', 'analytics', '1h'],
      queryFn: () => api.analytics.get({ start_after: rangeToStartAfter('1h') }),
      enabled: windowNeeded('1h'),
      refetchInterval: 30000,
    }),
    '24h': useQuery({
      queryKey: ['alerts', 'analytics', '24h'],
      queryFn: () => api.analytics.get({ start_after: rangeToStartAfter('24h') }),
      enabled: windowNeeded('24h'),
      refetchInterval: 30000,
    }),
    '7d': useQuery({
      queryKey: ['alerts', 'analytics', '7d'],
      queryFn: () => api.analytics.get({ start_after: rangeToStartAfter('7d') }),
      enabled: windowNeeded('7d'),
      refetchInterval: 30000,
    }),
  };

  const traceQueries = {
    '1h': useQuery({
      queryKey: ['alerts', 'traces', '1h'],
      queryFn: () => api.traces.list({ limit: 200, sort: 'start_time', start_after: rangeToStartAfter('1h') }),
      enabled: tracesNeeded('1h'),
      refetchInterval: 30000,
    }),
    '24h': useQuery({
      queryKey: ['alerts', 'traces', '24h'],
      queryFn: () => api.traces.list({ limit: 200, sort: 'start_time', start_after: rangeToStartAfter('24h') }),
      enabled: tracesNeeded('24h'),
      refetchInterval: 30000,
    }),
    '7d': useQuery({
      queryKey: ['alerts', 'traces', '7d'],
      queryFn: () => api.traces.list({ limit: 200, sort: 'start_time', start_after: rangeToStartAfter('7d') }),
      enabled: tracesNeeded('7d'),
      refetchInterval: 30000,
    }),
  };

  const values = useMemo<Record<string, number | null>>(() => {
    const map: Record<string, number | null> = {};
    for (const rule of rules) {
      if (!rule.enabled) {
        map[rule.id] = null;
        continue;
      }
      const analytics = analyticsQueries[rule.window].data;
      const traces: TraceSummary[] | undefined = traceQueries[rule.window].data?.traces;
      map[rule.id] = extractMetric(rule.metric, analytics, traces);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules, analyticsQueries['1h'].data, analyticsQueries['24h'].data, analyticsQueries['7d'].data, traceQueries['1h'].data, traceQueries['24h'].data, traceQueries['7d'].data]);

  const anyLoading = ALERT_WINDOWS.some((window) => (windowNeeded(window) && analyticsQueries[window].isLoading) || (tracesNeeded(window) && traceQueries[window].isLoading));
  const valuesKey = rules.map((rule) => `${rule.id}:${values[rule.id] ?? ''}`).join('|');
  const rulesKey = rules
    .map((rule) => `${rule.id}:${rule.enabled}:${rule.metric}:${rule.comparator}:${rule.threshold}:${rule.window}:${rule.lastValue ?? ''}:${rule.lastTriggeredAt ?? ''}`)
    .join('|');

  const stateFor = (rule: AlertRule): RuleState => {
    if (!rule.enabled) return 'paused';
    const value = values[rule.id];
    if (value == null || !Number.isFinite(value)) return 'waiting';
    return compareValue(value, rule.comparator, rule.threshold) ? 'firing' : 'ok';
  };

  // Persist the observed value and firing time so cards show history across reloads.
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const updatingRef = useRef(false);
  useEffect(() => {
    if (updatingRef.current) return;
    const updates: AlertRule[] = [];
    for (const rule of rulesRef.current) {
      if (!rule.enabled) continue;
      const value = valuesRef.current[rule.id];
      if (value == null || !Number.isFinite(value)) continue;
      const firing = compareValue(value, rule.comparator, rule.threshold);
      const previous = rule.lastValue;
      const previousFiring = previous != null && compareValue(previous, rule.comparator, rule.threshold);
      const next: AlertRule = { ...rule };
      let changed = false;
      if (previous == null || Math.abs(previous - value) > 1e-9) {
        next.lastValue = value;
        changed = true;
      }
      if (firing && !previousFiring) {
        next.lastTriggeredAt = Date.now();
        changed = true;
      }
      if (changed) updates.push(next);
    }
    if (!updates.length) return;
    updatingRef.current = true;
    void alertsRepo
      .bulkPut(updates)
      .catch(() => undefined)
      .finally(() => {
        updatingRef.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rulesKey, valuesKey]);

  const reloadAll = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        ...ALERT_WINDOWS.map((window) => (windowNeeded(window) ? analyticsQueries[window].refetch() : Promise.resolve())),
        ...ALERT_WINDOWS.map((window) => (tracesNeeded(window) ? traceQueries[window].refetch() : Promise.resolve())),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const loadStarter = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setSeeding(false);
    }
  };

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (rule: AlertRule) => {
    setEditing(rule);
    setFormOpen(true);
  };

  const toggleEnabled = async (rule: AlertRule, checked: boolean) => {
    try {
      await alertsRepo.put({ ...rule, enabled: checked });
      toast(checked ? `Enabled “${rule.name}”` : `Paused “${rule.name}”`);
    } catch (err) {
      toast('Could not update the rule', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await alertsRepo.remove(deleteTarget.id);
      toast('Alert rule deleted');
      setDeleteTarget(null);
    } catch (err) {
      toast('Could not delete the rule', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  const openTest = (rule: AlertRule) => {
    setTestTarget(rule);
    setTestResults([]);
    setTestBusy(false);
  };

  const sendTest = async () => {
    if (!testTarget || testBusy) return;
    const value = values[testTarget.id] ?? testTarget.lastValue ?? testTarget.threshold;
    const targets: { url: string; label: string; body: Record<string, unknown> }[] = [];
    if (testTarget.channels.webhookUrl) {
      targets.push({ url: testTarget.channels.webhookUrl, label: 'Webhook', body: buildAlertPayload(testTarget, value) });
    }
    if (testTarget.channels.slackWebhookUrl) {
      targets.push({ url: testTarget.channels.slackWebhookUrl, label: 'Slack', body: buildSlackPayload(testTarget, value) });
    }
    if (!targets.length) return;
    setTestBusy(true);
    setTestResults([]);
    const results: TestResult[] = [];
    for (const target of targets) {
      try {
        const response = await fetch(target.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(target.body),
        });
        results.push({
          url: target.url,
          label: target.label,
          ok: response.ok,
          detail: `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`,
        });
      } catch (err) {
        results.push({
          url: target.url,
          label: target.label,
          ok: false,
          detail: err instanceof Error ? `${err.message} (the browser or endpoint may block cross-origin requests)` : 'Network error',
        });
      }
    }
    setTestResults(results);
    setTestBusy(false);
    const okCount = results.filter((result) => result.ok).length;
    toast(okCount === results.length ? 'Test payload sent' : 'Test payload could not be delivered', {
      description: `${okCount} of ${results.length} endpoint${results.length === 1 ? '' : 's'} accepted the payload.`,
      tone: okCount === results.length ? 'success' : 'error',
    });
  };

  const states = useMemo(() => {
    const counts: Record<RuleState, number> = { firing: 0, ok: 0, paused: 0, waiting: 0 };
    for (const rule of rules) counts[stateFor(rule)]++;
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules, values]);

  const testValue = testTarget ? (values[testTarget.id] ?? testTarget.lastValue ?? testTarget.threshold) : null;

  return (
    <div>
      <PageHeader
        title="Alerts"
        description="Threshold rules on error rate, latency, cost, and feedback. Studio checks enabled rules in this browser tab every 30 seconds and can post the payload to a webhook or Slack URL."
        actions={
          <>
            <Button variant="secondary" onClick={() => void reloadAll()} disabled={refreshing || enabledRules.length === 0}>
              <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} /> Refresh
            </Button>
            {rules.length > 0 && (
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            )}
            <Button variant="primary" onClick={openNew}>
              <Plus className="h-4 w-4" /> New alert rule
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="py-16 text-center">
          <Spinner label="Loading alert rules…" />
        </div>
      ) : rules.length === 0 ? (
        <EmptyState
          icon={<BellRing className="h-5 w-5" />}
          title="No alert rules yet"
          description="Create a threshold rule such as “error rate above 8% over 1 hour”, or load the starter rules for error rate, latency, cost, and feedback."
          action={
            <>
              <Button variant="primary" onClick={openNew}>
                <Plus className="h-4 w-4" /> New alert rule
              </Button>
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            </>
          }
        />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Firing', value: states.firing, tone: states.firing ? 'text-bad' : 'text-fg' },
              { label: 'OK', value: states.ok, tone: 'text-ok' },
              { label: 'Paused', value: states.paused, tone: 'text-fg' },
              { label: 'Waiting for data', value: states.waiting, tone: 'text-fg-2' },
            ].map((tile) => (
              <Card key={tile.label} className="px-3.5 py-3">
                <p className="text-[11px] font-medium text-fg-3">{tile.label}</p>
                <p className={cn('mt-0.5 text-xl font-semibold leading-tight', tile.tone)}>{tile.value}</p>
              </Card>
            ))}
          </div>

          <p className="mb-3 text-[11.5px] leading-relaxed text-fg-3">
            Checks run in the browser while Studio is open ({anyLoading ? 'loading current values…' : 'values refresh every 30 seconds'}). Webhook payloads
            include the rule name, metric, current value, threshold, window, and a <code className="font-mono text-fg-2">fired_at</code> timestamp.
          </p>

          <div className="space-y-3">
            {rules.map((rule) => {
              const state = stateFor(rule);
              const value = values[rule.id] ?? null;
              const channels = alertChannelLabels(rule);
              const checkedAt = analyticsQueries[rule.window].dataUpdatedAt || traceQueries[rule.window].dataUpdatedAt;
              const ratio = value != null && rule.threshold > 0 ? Math.min(1, Math.max(0, value / rule.threshold)) : 0;
              return (
                <Card key={rule.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <Switch
                        checked={rule.enabled}
                        onCheckedChange={(checked) => void toggleEnabled(rule, checked)}
                        aria-label={`Enable alert rule ${rule.name}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[13.5px] font-semibold text-fg">{rule.name}</h3>
                          {state === 'firing' && (
                            <Badge tone="bad" dot>
                              Firing
                            </Badge>
                          )}
                          {state === 'ok' && (
                            <Badge tone="ok" dot>
                              OK
                            </Badge>
                          )}
                          {state === 'paused' && <Badge tone="neutral">Paused</Badge>}
                          {state === 'waiting' && (
                            <Badge tone="neutral" dot>
                              Waiting for data
                            </Badge>
                          )}
                          {channels.length === 0 ? (
                            <Badge tone="outline">No channels</Badge>
                          ) : (
                            channels.map((channel) => (
                              <Badge key={channel} tone="info">
                                {channel}
                              </Badge>
                            ))
                          )}
                        </div>
                        <p className="mt-1 text-[12.5px] text-fg-2">
                          <span className="font-medium text-fg">{conditionSentence(rule)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="secondary" size="xs" onClick={() => openTest(rule)}>
                        <Send className="h-3.5 w-3.5" /> Send test
                      </Button>
                      <Button variant="secondary" size="xs" onClick={() => openEdit(rule)}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        variant="danger-ghost"
                        size="icon-sm"
                        onClick={() => setDeleteTarget(rule)}
                        aria-label={`Delete alert rule ${rule.name}`}
                        title="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-fg-3">
                    <span>
                      Current:{' '}
                      {rule.enabled ? (
                        value == null ? (
                          <span className="text-fg-2">{anyLoading ? 'loading…' : 'no data yet'}</span>
                        ) : (
                          <span className={cn('font-semibold', state === 'firing' ? 'text-bad' : 'text-fg')}>
                            {formatMetricValue(rule.metric, value)}
                          </span>
                        )
                      ) : (
                        <span className="text-fg-2">paused</span>
                      )}
                    </span>
                    <span>
                      Threshold: <span className="font-medium text-fg-2">{formatMetricValue(rule.metric, rule.threshold)}</span> over {rule.window}
                    </span>
                    {rule.enabled && value != null && checkedAt ? (
                      <span>Checked {timeAgo(checkedAt / 1000)}</span>
                    ) : null}
                    {rule.lastTriggeredAt ? (
                      <span title={formatDateTime(rule.lastTriggeredAt / 1000)}>Last fired {timeAgo(rule.lastTriggeredAt / 1000)}</span>
                    ) : null}
                  </div>

                  {rule.enabled && (
                    <div className="mt-2.5">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                        <div
                          className={cn('h-full rounded-full transition-[width]', state === 'firing' ? 'bg-bad' : 'bg-accent')}
                          style={{ width: `${Math.round(ratio * 100)}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[10.5px] text-fg-3">
                        Current value relative to the {rule.comparator === '>' || rule.comparator === '>=' ? 'threshold' : 'floor'}.
                      </p>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}

      <AlertFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        rule={editing}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete alert rule"
        description={deleteTarget ? `Delete “${deleteTarget.name}”? The rule and its last value will be removed from this browser.` : undefined}
        confirmLabel="Delete rule"
        tone="danger"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
      />

      <Dialog
        open={Boolean(testTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setTestTarget(null);
            setTestResults([]);
          }
        }}
      >
        {testTarget && (
          <DialogContent
            title="Send test alert"
            description="Preview the payload, then post it to the configured channels."
            size="md"
            footer={
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setTestTarget(null);
                    setTestResults([]);
                  }}
                  disabled={testBusy}
                >
                  Close
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void sendTest()}
                  disabled={testBusy || (!testTarget.channels.webhookUrl && !testTarget.channels.slackWebhookUrl)}
                >
                  <Send className="h-3.5 w-3.5" /> {testBusy ? 'Sending…' : 'Send test payload'}
                </Button>
              </>
            }
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
                <Badge tone="accent">{testTarget.name}</Badge>
                <span>{conditionSentence(testTarget)}</span>
              </div>

              {!testTarget.channels.webhookUrl && !testTarget.channels.slackWebhookUrl ? (
                <p className="rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
                  No webhook or Slack URL is configured. Edit the rule to add a channel, then send the test again.
                </p>
              ) : (
                <>
                  <div>
                    <p className="eyebrow mb-1.5">Webhook JSON payload</p>
                    <JsonView value={buildAlertPayload(testTarget, testValue)} maxHeight="260px" />
                  </div>
                  {testTarget.channels.slackWebhookUrl && (
                    <div>
                      <p className="eyebrow mb-1.5">Slack message</p>
                      <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs leading-relaxed text-fg-2">
                        {String(buildSlackPayload(testTarget, testValue).text)}
                      </p>
                    </div>
                  )}
                  <div className="space-y-1.5 text-[11.5px] text-fg-3">
                    {testTarget.channels.webhookUrl && (
                      <p className="break-all">
                        <span className="font-medium text-fg-2">Webhook:</span> {testTarget.channels.webhookUrl}
                      </p>
                    )}
                    {testTarget.channels.slackWebhookUrl && (
                      <p className="break-all">
                        <span className="font-medium text-fg-2">Slack:</span> {testTarget.channels.slackWebhookUrl}
                      </p>
                    )}
                    <p>Browsers may block requests to endpoints that do not allow cross-origin calls. A blocked request is reported below.</p>
                  </div>
                </>
              )}

              {testResults.length > 0 && (
                <div className="space-y-1.5">
                  <p className="eyebrow">Results</p>
                  {testResults.map((result) => (
                    <div key={result.url} className="flex items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[11.5px]">
                      <Badge tone={result.ok ? 'ok' : 'bad'} dot>
                        {result.ok ? 'Delivered' : 'Failed'}
                      </Badge>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-fg-2">{result.label}</span>
                        <span className="block break-all text-fg-3">{result.url}</span>
                        <span className="block break-words text-fg-3">{result.detail}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
