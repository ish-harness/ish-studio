import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  LayoutDashboard,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { TraceSummary } from '../../api/types';
import { useRepoList } from '../../api/studio/hooks';
import { dashboardsRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { Dashboard, DashboardTemplate, DashboardWidget, FilterChip } from '../../api/studio/types';
import { useWorkspace, toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import {
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownTrigger,
} from '../../components/ui/Dropdown';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { Tooltip } from '../../components/ui/Overlay';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatNumber, rangeToStartAfter, timeAgo } from '../../lib/format';
import { uid } from '../../lib/id';
import { useQueryState } from '../../lib/useQueryState';
import {
  DASHBOARD_TEMPLATE_OPTIONS,
  DASH_RANGES,
  FILTER_KEY_OPTIONS,
  FILTER_OPS,
  METRIC_LABELS,
  RANGE_LABELS,
  SPAN_LABELS,
  TEMPLATE_META,
  TEMPLATE_ORDER,
  buildWidgetView,
  forcedGroupBy,
  makeWidget,
  templateWidgets,
  widgetSubtitle,
  type DashboardTemplateId,
  type DashRange,
} from './dashboardData';
import { WidgetChart, WidgetChartSkeleton } from './WidgetChart';

/* ------------------------------ widget card ----------------------------- */

interface WidgetCardProps {
  widget: DashboardWidget;
  index: number;
  total: number;
  traces: TraceSummary[];
  range: DashRange;
  loading: boolean;
  onMove: (direction: -1 | 1) => void;
  onSpan: (span: 1 | 2 | 3 | 4) => void;
  onEdit: () => void;
  onRemove: () => void;
}

const SPAN_CLASSES: Record<1 | 2 | 3 | 4, string> = {
  1: 'lg:col-span-3',
  2: 'lg:col-span-6',
  3: 'lg:col-span-9',
  4: 'lg:col-span-12',
};

function WidgetCard({ widget, index, total, traces, range, loading, onMove, onSpan, onEdit, onRemove }: WidgetCardProps) {
  const view = useMemo(() => buildWidgetView(widget, traces, range), [widget, traces, range]);
  const title = widget.title || 'Untitled widget';
  return (
    <Card className={cn('flex min-w-0 flex-col p-4', SPAN_CLASSES[widget.span] ?? 'lg:col-span-6')} data-widget-id={widget.id}>
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
        <div className="min-w-0 flex-1 basis-[180px]">
          <h3 className="truncate text-[13px] font-semibold text-fg" title={title}>
            {title}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-fg-3" title={`${widgetSubtitle(widget)} · ${view.headline}`}>
            {widgetSubtitle(widget)} <span className="text-fg-3/70">·</span>{' '}
            <span className="font-medium text-fg-2">{view.headline}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-0.5">
          <Tooltip label="Move up">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${title} up`}
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
          <Tooltip label="Move down">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Move ${title} down`}
              disabled={index === total - 1}
              onClick={() => onMove(1)}
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
          <select
            aria-label={`Size of ${title}`}
            title="Widget size"
            value={String(widget.span)}
            onChange={(event) => onSpan(Number(event.target.value) as 1 | 2 | 3 | 4)}
            className="h-7 rounded-md border border-line bg-surface px-1.5 text-[11px] font-medium text-fg-2 transition-colors hover:border-line-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          >
            <option value="1">S</option>
            <option value="2">M</option>
            <option value="3">L</option>
            <option value="4">XL</option>
          </select>
          <Tooltip label="Edit widget">
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${title}`} onClick={onEdit}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
          <Tooltip label="Remove widget">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${title}`}
              className="text-fg-3 hover:bg-bad-soft hover:text-bad"
              onClick={onRemove}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
        </div>
      </div>
      <div className="mt-3 min-w-0 flex-1">
        {loading ? <WidgetChartSkeleton /> : <WidgetChart view={view} />}
      </div>
    </Card>
  );
}

/* --------------------------- dashboard dialog --------------------------- */

interface DashboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'new' | 'edit';
  initial?: Pick<Dashboard, 'name' | 'description'>;
  onSave: (values: { name: string; description: string; template?: DashboardTemplateId }) => void;
}

function DashboardFormDialog({ open, onOpenChange, mode, initial, onSave }: DashboardDialogProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [template, setTemplate] = useState<DashboardTemplateId>('blank');
  const selectedTemplate = DASHBOARD_TEMPLATE_OPTIONS.find((option) => option.id === template);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave({
      name: trimmed,
      description: description.trim(),
      template: mode === 'new' ? template : undefined,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={mode === 'new' ? 'New dashboard' : 'Edit dashboard'}
        description={mode === 'new' ? 'Name the dashboard and optionally start from a template.' : 'Update the dashboard name and description.'}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="dashboard-form" disabled={!name.trim()}>
              {mode === 'new' ? 'Create dashboard' : 'Save changes'}
            </Button>
          </>
        }
      >
        <form id="dashboard-form" onSubmit={submit} className="space-y-3.5">
          <Field label="Name" htmlFor="dash-name" required>
            <Input
              id="dash-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Support operations"
              autoFocus
              required
            />
          </Field>
          <Field label="Description" htmlFor="dash-description">
            <Textarea
              id="dash-description"
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What should this dashboard answer?"
            />
          </Field>
          {mode === 'new' && (
            <Field label="Start from template" htmlFor="dash-template" hint={selectedTemplate?.description}>
              <Select
                id="dash-template"
                value={template}
                onChange={(event) => setTemplate(event.target.value as DashboardTemplateId)}
                className="w-full"
              >
                {DASHBOARD_TEMPLATE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ----------------------------- widget dialog ---------------------------- */

interface WidgetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: DashboardWidget | null;
  onSave: (widget: DashboardWidget) => void;
}

function WidgetFormDialog({ open, onOpenChange, initial, onSave }: WidgetDialogProps) {
  const [title, setTitle] = useState(initial?.title ?? TEMPLATE_META.error_rate.defaultTitle);
  const [template, setTemplate] = useState<DashboardTemplate>(initial?.template ?? 'error_rate');
  const [metric, setMetric] = useState<DashboardWidget['metric']>(initial?.metric ?? TEMPLATE_META.error_rate.metric);
  const [groupBy, setGroupBy] = useState<NonNullable<DashboardWidget['groupBy']>>(initial?.groupBy ?? '');
  const [span, setSpan] = useState<1 | 2 | 3 | 4>(initial?.span ?? 2);
  const [filters, setFilters] = useState<FilterChip[]>(initial?.filters ?? []);

  const meta = TEMPLATE_META[template];
  const forced = forcedGroupBy(template);
  const showGroupBy = forced !== undefined || template === 'trace_volume' || template === 'custom';

  const changeTemplate = (next: DashboardTemplate) => {
    const prevDefault = TEMPLATE_META[template].defaultTitle;
    const nextMeta = TEMPLATE_META[next];
    setTemplate(next);
    setMetric(nextMeta.metric);
    setGroupBy(forcedGroupBy(next) ?? '');
    if (!initial) setSpan(nextMeta.span);
    setTitle((current) => {
      const trimmed = current.trim();
      const isDefault = !trimmed || trimmed === prevDefault || TEMPLATE_ORDER.some((item) => TEMPLATE_META[item].defaultTitle === trimmed);
      return isDefault ? nextMeta.defaultTitle : current;
    });
  };

  const addFilter = () => {
    const first = FILTER_KEY_OPTIONS[0];
    setFilters((current) => [...current, { key: first.value, op: first.op, value: '' }]);
  };

  const patchFilter = (index: number, patch: Partial<FilterChip>) => {
    setFilters((current) => current.map((chip, chipIndex) => (chipIndex === index ? { ...chip, ...patch } : chip)));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: DashboardWidget = {
      id: initial?.id ?? uid('w'),
      title: title.trim() || meta.defaultTitle,
      template,
      metric,
      groupBy: forced ?? (showGroupBy ? groupBy : ''),
      span,
      filters: filters
        .map((chip) => ({ ...chip, value: chip.value.trim() }))
        .filter((chip) => chip.value !== ''),
    };
    onSave(next);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={initial ? 'Edit widget' : 'Add widget'}
        description="Pick a chart template, aggregation, size, and optional filters."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="widget-form">
              {initial ? 'Save widget' : 'Add widget'}
            </Button>
          </>
        }
      >
        <form id="widget-form" onSubmit={submit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Widget title" htmlFor="widget-title" hint={`Leave blank to use “${meta.defaultTitle}”.`}>
              <Input
                id="widget-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={meta.defaultTitle}
              />
            </Field>
            <Field label="Template" htmlFor="widget-template" hint={meta.description}>
              <Select
                id="widget-template"
                value={template}
                onChange={(event) => changeTemplate(event.target.value as DashboardTemplate)}
                className="w-full"
              >
                {TEMPLATE_ORDER.map((item) => (
                  <option key={item} value={item}>
                    {TEMPLATE_META[item].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Metric" htmlFor="widget-metric" hint="Aggregation applied where the template supports it.">
              <Select
                id="widget-metric"
                value={metric}
                onChange={(event) => setMetric(event.target.value as DashboardWidget['metric'])}
                className="w-full"
              >
                {(Object.keys(METRIC_LABELS) as DashboardWidget['metric'][]).map((item) => (
                  <option key={item} value={item}>
                    {METRIC_LABELS[item]}
                  </option>
                ))}
              </Select>
            </Field>
            {showGroupBy ? (
              <Field
                label="Group by"
                htmlFor="widget-group"
                hint={forced ? `This template is grouped by ${forced}.` : 'Split bars or stacked series by a dimension.'}
              >
                <Select
                  id="widget-group"
                  value={forced ?? groupBy}
                  disabled={Boolean(forced)}
                  onChange={(event) => setGroupBy(event.target.value as NonNullable<DashboardWidget['groupBy']>)}
                  className="w-full"
                >
                  {!forced && <option value="">None (over time)</option>}
                  <option value="model">Model</option>
                  <option value="agent">Agent</option>
                  <option value="status">Status</option>
                </Select>
              </Field>
            ) : (
              <Field label="Chart style" hint="Template determines how traces are grouped.">
                <div className="flex h-9 items-center rounded-lg border border-line bg-surface-2 px-3 text-xs text-fg-3">
                  {meta.label}
                </div>
              </Field>
            )}
            <Field label="Size" htmlFor="widget-span" hint="Small, medium, large, or full width on desktop." className="sm:col-span-2 sm:max-w-[220px]">
              <Select
                id="widget-span"
                value={String(span)}
                onChange={(event) => setSpan(Number(event.target.value) as 1 | 2 | 3 | 4)}
                className="w-full"
              >
                {([1, 2, 3, 4] as const).map((value) => (
                  <option key={value} value={value}>
                    {SPAN_LABELS[value]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="rounded-xl border border-line bg-surface-2/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-fg">Filters</p>
                <p className="text-[11px] text-fg-3">
                  Only traces matching all filters are counted. Same keys as the trace query language.
                </p>
              </div>
              <Button variant="secondary" size="xs" onClick={addFilter}>
                <Plus className="h-3 w-3" /> Add filter
              </Button>
            </div>
            {filters.length === 0 ? (
              <p className="mt-2.5 rounded-lg border border-dashed border-line-strong/70 bg-surface/60 px-3 py-2.5 text-[11.5px] text-fg-3">
                No filters. This widget uses every trace in the range.
              </p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {filters.map((chip, index) => {
                  const keyMeta = FILTER_KEY_OPTIONS.find((option) => option.value === chip.key);
                  return (
                    <div
                      key={index}
                      className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_84px_minmax(0,1fr)_auto]"
                    >
                      <Select
                        aria-label={`Filter ${index + 1} key`}
                        value={chip.key}
                        onChange={(event) => {
                          const key = event.target.value;
                          const option = FILTER_KEY_OPTIONS.find((item) => item.value === key);
                          patchFilter(index, { key, op: option?.op ?? '=' });
                        }}
                        className="w-full"
                      >
                        {FILTER_KEY_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label={`Filter ${index + 1} operator`}
                        value={chip.op}
                        onChange={(event) => patchFilter(index, { op: event.target.value as FilterChip['op'] })}
                        className="w-full"
                      >
                        {FILTER_OPS.map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`Filter ${index + 1} value`}
                        value={chip.value}
                        onChange={(event) => patchFilter(index, { value: event.target.value })}
                        placeholder={keyMeta?.placeholder ?? 'value'}
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove filter ${index + 1}`}
                        onClick={() => setFilters((current) => current.filter((_, chipIndex) => chipIndex !== index))}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------- page --------------------------------- */

function isDashRange(value: string): value is DashRange {
  return (DASH_RANGES as readonly string[]).includes(value);
}

export function DashboardsPage() {
  const queryClient = useQueryClient();
  const { project } = useWorkspace();
  const [dashboardParam, setDashboardParam] = useQueryState<string>('dashboard', '');
  const [rangeParam, setRangeParam] = useQueryState<string>('range', '7d');
  const range: DashRange = isDashRange(rangeParam) ? rangeParam : '7d';

  const { items: dashboards, loading } = useRepoList(dashboardsRepo);

  const selected = useMemo(() => {
    if (!dashboards.length) return undefined;
    return dashboards.find((item) => item.id === dashboardParam) ?? dashboards[0];
  }, [dashboards, dashboardParam]);

  useEffect(() => {
    if (!dashboards.length) return;
    if (!dashboardParam || !dashboards.some((item) => item.id === dashboardParam)) {
      setDashboardParam(dashboards[0].id);
    }
  }, [dashboards, dashboardParam, setDashboardParam]);

  const startAfter = rangeToStartAfter(range);
  const tracesQuery = useQuery({
    queryKey: ['dashboards', 'traces', range],
    queryFn: () => api.traces.list({ limit: 250, sort: 'start_time', start_after: startAfter }),
    staleTime: 30000,
  });
  const analyticsQuery = useQuery({
    queryKey: ['dashboards', 'analytics', range],
    queryFn: () => api.analytics.get({ start_after: startAfter }),
    staleTime: 30000,
  });

  const traces = useMemo(
    () => (tracesQuery.data?.traces ?? []).filter((trace) => project === 'all' || trace.agent_name === project),
    [tracesQuery.data, project],
  );

  const [dashDialog, setDashDialog] = useState<{ mode: 'new' | 'edit'; key: number } | null>(null);
  const [widgetDialog, setWidgetDialog] = useState<{ widget: DashboardWidget | null; key: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Dashboard | null>(null);
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const dashboardsQueryKey = ['dashboards'] as const;
  const invalidateDashboards = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: dashboardsQueryKey });
  }, [queryClient]);

  const refresh = () => {
    invalidateDashboards();
  };

  const loadStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { description: 'Sample dashboards, datasets, prompts, and queues are ready.', tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSeeding(false);
    }
  };

  const saveDashboard = async (next: Dashboard, message?: string) => {
    await dashboardsRepo.put({ ...next, updatedAt: Date.now() });
    if (message) toast(message, { tone: 'success' });
  };

  const updateWidgets = async (widgets: DashboardWidget[], message?: string) => {
    if (!selected) return;
    try {
      await saveDashboard({ ...selected, widgets }, message);
    } catch (err) {
      toast('Could not save dashboard', {
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const handleDashboardSave = async (values: { name: string; description: string; template?: DashboardTemplateId }) => {
    try {
      if (dashDialog?.mode === 'edit' && selected) {
        await saveDashboard({ ...selected, name: values.name, description: values.description }, 'Dashboard saved');
        return;
      }
      const nowMs = Date.now();
      const dashboard: Dashboard = {
        id: uid('dash'),
        name: values.name,
        description: values.description,
        widgets: templateWidgets(values.template ?? 'blank'),
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      await dashboardsRepo.put(dashboard);
      setDashboardParam(dashboard.id);
      toast(`Dashboard “${dashboard.name}” created`, {
        description: dashboard.widgets.length ? `${dashboard.widgets.length} starter widgets added.` : undefined,
        tone: 'success',
      });
    } catch (err) {
      toast('Could not save dashboard', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const handleWidgetSave = async (widget: DashboardWidget) => {
    if (!selected) return;
    const exists = selected.widgets.some((item) => item.id === widget.id);
    const widgets = exists
      ? selected.widgets.map((item) => (item.id === widget.id ? widget : item))
      : [...selected.widgets, widget];
    try {
      await updateWidgets(widgets, exists ? `Updated “${widget.title}”` : `Added “${widget.title}”`);
    } catch (err) {
      toast('Could not save widget', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const quickAdd = async (template: DashboardTemplate) => {
    if (!selected) return;
    const widget = makeWidget(template);
    try {
      await updateWidgets([...selected.widgets, widget], `Added “${widget.title}”`);
    } catch (err) {
      toast('Could not add widget', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const confirmDeleteDashboard = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await dashboardsRepo.remove(deleteTarget.id);
      setDeleteTarget(null);
      toast(`Deleted “${deleteTarget.name}”`);
    } catch (err) {
      toast('Could not delete dashboard', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const refreshing = tracesQuery.isFetching || analyticsQuery.isFetching;
  const totalInRange = analyticsQuery.data?.total_traces;

  return (
    <>
      <PageHeader
        title="Dashboards"
        description="Build live views of error rate, latency, token spend, cost, and feedback from the traces in ish-server."
        actions={
          <>
            <Select
              aria-label="Time range"
              value={range}
              onChange={(event) => setRangeParam(event.target.value)}
              className="w-[136px]"
            >
              {DASH_RANGES.map((item) => (
                <option key={item} value={item}>
                  {RANGE_LABELS[item]}
                </option>
              ))}
            </Select>
            <Button variant="secondary" size="sm" onClick={refresh} aria-label="Refresh dashboard data">
              <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} /> Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => setDashDialog({ mode: 'new', key: Date.now() })}>
              <Plus className="h-3.5 w-3.5" /> New dashboard
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12" aria-label="Loading dashboards">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="skeleton h-[286px] rounded-xl lg:col-span-6" />
          ))}
        </div>
      ) : dashboards.length === 0 ? (
        <EmptyState
          icon={<LayoutDashboard className="h-5 w-5" />}
          title="No dashboards yet"
          description="Create a dashboard from scratch, or load starter content with two sample dashboards, datasets, prompts, and queues."
          action={
            <>
              <Button variant="primary" size="sm" onClick={() => setDashDialog({ mode: 'new', key: Date.now() })}>
                <Plus className="h-3.5 w-3.5" /> New dashboard
              </Button>
              <Button variant="secondary" size="sm" onClick={loadStarter} disabled={seeding}>
                <Sparkles className="h-3.5 w-3.5" /> {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            </>
          }
        />
      ) : selected ? (
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
          <Card className="flex shrink-0 gap-2 overflow-x-auto p-2 xl:sticky xl:top-[72px] xl:w-[252px] xl:flex-col xl:overflow-visible">
            <p className="hidden px-1.5 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-fg-3 xl:block">
              Dashboards
            </p>
            {dashboards.map((item) => {
              const active = selected.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setDashboardParam(item.id)}
                  className={cn(
                    'min-w-[214px] shrink-0 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 xl:min-w-0 xl:w-full',
                    active ? 'border-accent/40 bg-accent-soft' : 'border-transparent hover:bg-surface-2',
                  )}
                >
                  <span className={cn('block truncate text-[12.5px] font-semibold', active ? 'text-accent' : 'text-fg')}>
                    {item.name}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-fg-3">
                    {item.description || 'No description'}
                  </span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-[10.5px] text-fg-3">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full px-1.5 py-0 text-[10px] font-medium leading-4',
                        active ? 'bg-accent/15 text-accent' : 'bg-surface-3 text-fg-2',
                      )}
                    >
                      {item.widgets.length} widget{item.widgets.length === 1 ? '' : 's'}
                    </span>
                    <span className="truncate">Updated {timeAgo(item.updatedAt / 1000)}</span>
                  </span>
                </button>
              );
            })}
          </Card>

          <div className="min-w-0 flex-1 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="min-w-0 truncate text-[17px] font-semibold tracking-[-0.01em] text-fg">{selected.name}</h2>
                  <Badge tone="neutral">{selected.widgets.length} widgets</Badge>
                  <Badge tone="outline">{RANGE_LABELS[range]}</Badge>
                </div>
                {selected.description && <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-fg-3">{selected.description}</p>}
                <p className="mt-1 text-[11px] text-fg-3">
                  Updated {timeAgo(selected.updatedAt / 1000)}
                  {typeof totalInRange === 'number' ? ` · ${formatNumber(totalInRange)} traces in range` : ''}
                  {project !== 'all' ? ` · project ${project}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <DropdownMenu>
                  <DropdownTrigger asChild>
                    <Button variant="secondary" size="sm">
                      <Plus className="h-3.5 w-3.5" /> Quick add <ChevronDown className="h-3 w-3" />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent align="end" className="max-h-[340px] w-[290px] overflow-y-auto">
                    <DropdownLabel>Chart templates</DropdownLabel>
                    {TEMPLATE_ORDER.map((template) => (
                      <DropdownItem key={template} onSelect={() => void quickAdd(template)} className="items-start">
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-medium text-fg">{TEMPLATE_META[template].label}</span>
                          <span className="block whitespace-normal text-[11px] leading-snug text-fg-3">
                            {TEMPLATE_META[template].description}
                          </span>
                        </span>
                      </DropdownItem>
                    ))}
                  </DropdownContent>
                </DropdownMenu>
                <Button variant="primary" size="sm" onClick={() => setWidgetDialog({ widget: null, key: Date.now() })}>
                  <Plus className="h-3.5 w-3.5" /> Add widget
                </Button>
                <Tooltip label="Edit dashboard">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Edit dashboard"
                    onClick={() => setDashDialog({ mode: 'edit', key: Date.now() })}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
                <Tooltip label="Delete dashboard">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete dashboard"
                    className="text-bad hover:bg-bad-soft hover:text-bad"
                    onClick={() => setDeleteTarget(selected)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </Tooltip>
              </div>
            </div>

            {tracesQuery.isError && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-xs text-bad"
                role="alert"
              >
                <span>
                  Could not load traces from ish-server:{' '}
                  {tracesQuery.error instanceof Error ? tracesQuery.error.message : 'unknown error'}
                </span>
                <Button variant="secondary" size="xs" onClick={() => void tracesQuery.refetch()}>
                  Try again
                </Button>
              </div>
            )}

            {tracesQuery.isLoading ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12" aria-label="Loading widgets">
                {selected.widgets.length === 0
                  ? [0, 1, 2, 3].map((item) => (
                      <div key={item} className="skeleton h-[286px] rounded-xl lg:col-span-6" />
                    ))
                  : selected.widgets.map((widget) => (
                      <div
                        key={widget.id}
                        className={cn('skeleton h-[286px] rounded-xl', SPAN_CLASSES[widget.span] ?? 'lg:col-span-6')}
                      />
                    ))}
              </div>
            ) : selected.widgets.length === 0 ? (
              <EmptyState
                icon={<LayoutDashboard className="h-5 w-5" />}
                title="This dashboard has no widgets yet"
                description="Add a widget with the template, aggregation, and filter controls, or use Quick add to insert a chart template in one click."
                action={
                  <>
                    <Button variant="primary" size="sm" onClick={() => setWidgetDialog({ widget: null, key: Date.now() })}>
                      <Plus className="h-3.5 w-3.5" /> Add widget
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void quickAdd('error_rate')}>
                      <Sparkles className="h-3.5 w-3.5" /> Add error rate chart
                    </Button>
                  </>
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                {selected.widgets.map((widget, index) => (
                  <WidgetCard
                    key={widget.id}
                    widget={widget}
                    index={index}
                    total={selected.widgets.length}
                    traces={traces}
                    range={range}
                    loading={tracesQuery.isLoading}
                    onMove={(direction) => {
                      const target = index + direction;
                      if (target < 0 || target >= selected.widgets.length) return;
                      const next = [...selected.widgets];
                      [next[index], next[target]] = [next[target], next[index]];
                      void updateWidgets(next);
                    }}
                    onSpan={(span) => {
                      const next = selected.widgets.map((item) => (item.id === widget.id ? { ...item, span } : item));
                      void updateWidgets(next);
                    }}
                    onEdit={() => setWidgetDialog({ widget, key: Date.now() })}
                    onRemove={() => {
                      const next = selected.widgets.filter((item) => item.id !== widget.id);
                      void updateWidgets(next, `Removed “${widget.title || 'widget'}”`);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {dashDialog && (
        <DashboardFormDialog
          key={`${dashDialog.mode}-${dashDialog.key}`}
          open
          mode={dashDialog.mode}
          initial={dashDialog.mode === 'edit' ? selected : undefined}
          onOpenChange={(open) => {
            if (!open) setDashDialog(null);
          }}
          onSave={(values) => void handleDashboardSave(values)}
        />
      )}

      {widgetDialog && (
        <WidgetFormDialog
          key={`widget-${widgetDialog.key}`}
          open
          initial={widgetDialog.widget}
          onOpenChange={(open) => {
            if (!open) setWidgetDialog(null);
          }}
          onSave={(widget) => void handleWidgetSave(widget)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete dashboard"
        description={
          deleteTarget
            ? `Delete “${deleteTarget.name}” and its ${deleteTarget.widgets.length} widget${deleteTarget.widgets.length === 1 ? '' : 's'}? This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete dashboard"
        busy={busy}
        onConfirm={() => void confirmDeleteDashboard()}
      />
    </>
  );
}
