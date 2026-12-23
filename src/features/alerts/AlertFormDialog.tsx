import { useEffect, useState, type FormEvent } from 'react';
import { alertsRepo } from '../../api/studio/repos';
import type { AlertMetric, AlertRule } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Button } from '../../components/ui/Button';
import { Switch } from '../../components/ui/Checkbox';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { Field, Input, Select } from '../../components/ui/Input';
import { uid } from '../../lib/id';
import { ALERT_WINDOWS, COMPARATORS, METRIC_OPTIONS, thresholdHint } from './alertUtils';

export interface AlertFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule?: AlertRule | null;
}

export function AlertFormDialog({ open, onOpenChange, rule }: AlertFormDialogProps) {
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<AlertMetric>('error_rate');
  const [comparator, setComparator] = useState<AlertRule['comparator']>('>');
  const [threshold, setThreshold] = useState('0.1');
  const [window, setWindow] = useState<AlertRule['window']>('1h');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [slackWebhookUrl, setSlackWebhookUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(rule?.name ?? '');
    setMetric(rule?.metric ?? 'error_rate');
    setComparator(rule?.comparator ?? '>');
    setThreshold(rule ? String(rule.threshold) : '0.1');
    setWindow(rule?.window ?? '1h');
    setWebhookUrl(rule?.channels?.webhookUrl ?? '');
    setSlackWebhookUrl(rule?.channels?.slackWebhookUrl ?? '');
    setEnabled(rule?.enabled ?? true);
    setError('');
    setBusy(false);
  }, [open, rule]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the rule a name.');
      return;
    }
    const numeric = Number(threshold);
    if (threshold.trim() === '' || !Number.isFinite(numeric)) {
      setError('Enter a numeric threshold.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const channels: AlertRule['channels'] = {};
      if (webhookUrl.trim()) channels.webhookUrl = webhookUrl.trim();
      if (slackWebhookUrl.trim()) channels.slackWebhookUrl = slackWebhookUrl.trim();
      const saved: AlertRule = {
        id: rule?.id ?? uid('alert'),
        name: trimmed,
        metric,
        comparator,
        threshold: numeric,
        window,
        channels,
        enabled,
        createdAt: rule?.createdAt ?? Date.now(),
        lastTriggeredAt: rule?.lastTriggeredAt,
        lastValue: rule?.lastValue,
      };
      await alertsRepo.put(saved);
      toast(rule ? 'Alert rule updated' : 'Alert rule created', { tone: 'success' });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the rule.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={rule ? 'Edit alert rule' : 'New alert rule'}
        description="Choose a metric, threshold, and time window. Rules are checked in this browser while Studio is open."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="alert-form" disabled={busy}>
              {busy ? 'Saving…' : rule ? 'Save rule' : 'Create rule'}
            </Button>
          </>
        }
      >
        <form id="alert-form" onSubmit={submit} className="space-y-3.5">
          <Field label="Name" required>
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Error rate spike" autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Metric" className="sm:col-span-3">
              <Select value={metric} onChange={(event) => setMetric(event.target.value as AlertMetric)} className="w-full">
                {METRIC_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Condition" className="w-[90px]">
              <Select
                value={comparator}
                onChange={(event) => setComparator(event.target.value as AlertRule['comparator'])}
                className="w-full"
                aria-label="Comparator"
              >
                {COMPARATORS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Threshold" required hint={thresholdHint(metric)} className="sm:col-span-2">
              <Input
                type="number"
                step="any"
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
                placeholder={metric === 'error_rate' ? '0.08' : metric === 'p95_latency_ms' ? '6000' : metric === 'total_cost_usd' ? '25' : '3.5'}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-[150px_minmax(0,1fr)]">
            <Field label="Time window">
              <Select value={window} onChange={(event) => setWindow(event.target.value as AlertRule['window'])} className="w-full">
                {ALERT_WINDOWS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-end">
              <div className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2">
                <div>
                  <p className="text-xs font-medium text-fg">Rule enabled</p>
                  <p className="text-[11px] text-fg-3">Paused rules keep their settings and last value.</p>
                </div>
                <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Rule enabled" />
              </div>
            </div>
          </div>
          <Field label="Webhook URL" hint="Receives the JSON alert payload with a POST request.">
            <Input
              type="url"
              value={webhookUrl}
              onChange={(event) => setWebhookUrl(event.target.value)}
              placeholder="https://alerts.example.internal/hooks/ish"
            />
          </Field>
          <Field label="Slack webhook URL" hint="Receives a short Slack message payload.">
            <Input
              type="url"
              value={slackWebhookUrl}
              onChange={(event) => setSlackWebhookUrl(event.target.value)}
              placeholder="https://hooks.slack.com/services/…"
            />
          </Field>
          {error && (
            <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
