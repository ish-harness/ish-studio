import { useId } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '../../lib/cn';
import {
  SERIES_COLORS,
  formatAxisValue,
  formatWidgetValue,
  type WidgetValueKind,
  type WidgetView,
} from './dashboardData';

const COLORS = {
  accent: 'rgb(var(--c-accent))',
  ok: 'rgb(var(--c-ok))',
  bad: 'rgb(var(--c-bad))',
  warn: 'rgb(var(--c-warn))',
  info: 'rgb(var(--c-info))',
  violet: 'rgb(var(--c-violet))',
  grid: 'rgb(var(--c-line))',
  tick: 'rgb(var(--c-fg-3))',
};

const TOOLTIP_STYLE = {
  background: 'rgb(var(--c-surface))',
  border: '1px solid rgb(var(--c-line))',
  borderRadius: 8,
  fontSize: 11,
  color: 'rgb(var(--c-fg))',
  boxShadow: '0 8px 20px rgb(16 24 40 / 0.12)',
};

const TOOLTIP_LABEL_STYLE = { color: 'rgb(var(--c-fg-2))', fontSize: 11, marginBottom: 2 };

function tickFormatter(kind: WidgetValueKind) {
  return (value: unknown) => formatAxisValue(kind, Number(value));
}

function tooltipFormatter(kind: WidgetValueKind) {
  return (value: unknown, name: unknown): [string, string] => [
    formatWidgetValue(kind, Number(value)),
    String(name ?? ''),
  ];
}

const TICK = { fontSize: 10, fill: COLORS.tick };
const AXIS_LINE = { stroke: COLORS.grid };

/** Render the computed view of a dashboard widget with Recharts. */
export function WidgetChart({ view }: { view: WidgetView }) {
  const gradientId = useId().replace(/[:]/g, '');

  if (view.kind === 'empty') {
    return (
      <div
        role="img"
        aria-label={view.ariaLabel}
        className="flex h-[220px] items-center justify-center rounded-lg border border-dashed border-line-strong/70 bg-surface-2/40 px-4 text-center text-xs leading-relaxed text-fg-3"
      >
        {view.message}
      </div>
    );
  }

  if (view.kind === 'quantiles') {
    const max = Math.max(1, ...view.stats.map((stat) => stat.value));
    return (
      <div role="img" aria-label={view.ariaLabel} className="flex flex-col justify-center gap-3 py-2">
        <div className="grid grid-cols-3 gap-2">
          {view.stats.map((stat) => (
            <div key={stat.label} className="min-w-0 rounded-lg border border-line bg-surface-2 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">{stat.label}</p>
              <p className="mt-1 truncate text-[18px] font-semibold leading-tight tracking-tight text-fg">
                {formatWidgetValue(view.valueKind, stat.value)}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.max(2, (stat.value / max) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-fg-3">
          Latency percentiles across the filtered traces. Lower is better.
        </p>
      </div>
    );
  }

  if (view.kind === 'bar') {
    const palette = [COLORS.accent, COLORS.info, COLORS.ok, COLORS.violet, COLORS.warn, COLORS.bad];
    if (view.vertical) {
      return (
        <div className="h-[220px] w-full min-w-0" role="img" aria-label={view.ariaLabel}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={view.points} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 4 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={COLORS.grid} />
              <XAxis
                type="number"
                tick={TICK}
                tickLine={false}
                axisLine={AXIS_LINE}
                tickFormatter={tickFormatter(view.valueKind)}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={104}
                tick={TICK}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value: unknown) => {
                  const text = String(value ?? '');
                  return text.length > 16 ? `${text.slice(0, 15)}…` : text;
                }}
              />
              <RechartsTooltip
                cursor={{ fill: 'rgb(var(--c-line) / 0.35)' }}
                contentStyle={TOOLTIP_STYLE}
                labelStyle={TOOLTIP_LABEL_STYLE}
                formatter={tooltipFormatter(view.valueKind)}
                labelFormatter={(label: unknown) => String(label ?? '')}
              />
              <Bar dataKey="value" name="Value" barSize={16} radius={[0, 4, 4, 0]}>
                {view.points.map((point, index) => (
                  <Cell key={`${point.label}-${index}`} fill={palette[index % palette.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }
    return (
      <div className="h-[220px] w-full min-w-0" role="img" aria-label={view.ariaLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={view.points} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={COLORS.grid} />
            <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={AXIS_LINE} minTickGap={18} interval="preserveStartEnd" />
            <YAxis tick={TICK} tickLine={false} axisLine={false} tickFormatter={tickFormatter(view.valueKind)} width={48} />
            <RechartsTooltip
              cursor={{ fill: 'rgb(var(--c-line) / 0.35)' }}
              contentStyle={TOOLTIP_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
              formatter={tooltipFormatter(view.valueKind)}
              labelFormatter={(label: unknown) => String(label ?? '')}
            />
            <Bar dataKey="value" name="Value" maxBarSize={42} radius={[4, 4, 0, 0]}>
              {view.points.map((point, index) => (
                <Cell key={`${point.label}-${index}`} fill={palette[index % palette.length]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  const hasBar = view.series.some((series) => series.type === 'bar');
  const hasArea = view.series.some((series) => series.type === 'area');
  const showLegend = view.series.length > 1;
  const isStacked = hasBar && view.series.every((series) => series.type === 'bar');

  return (
    <div className="h-[220px] w-full min-w-0" role="img" aria-label={view.ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={view.points} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <defs>
            {view.series.map((series, index) =>
              series.type === 'area' ? (
                <linearGradient key={series.key} id={`${gradientId}-${index}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={series.color} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={series.color} stopOpacity={0.02} />
                </linearGradient>
              ) : null,
            )}
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={COLORS.grid} />
          <XAxis
            dataKey="label"
            tick={TICK}
            tickLine={false}
            axisLine={AXIS_LINE}
            minTickGap={22}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={TICK}
            tickLine={false}
            axisLine={false}
            tickFormatter={tickFormatter(view.valueKind)}
            width={48}
            allowDecimals={view.valueKind === 'percent' || view.valueKind === 'cost' || view.valueKind === 'number'}
          />
          <RechartsTooltip
            cursor={{ fill: 'rgb(var(--c-line) / 0.3)' }}
            contentStyle={TOOLTIP_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={tooltipFormatter(view.valueKind)}
            labelFormatter={(label: unknown) => String(label ?? '')}
          />
          {showLegend && (
            <Legend
              iconType={hasArea && !hasBar ? 'plainline' : 'circle'}
              iconSize={8}
              wrapperStyle={{ fontSize: 11, color: COLORS.tick, paddingTop: 2 }}
            />
          )}
          {view.series.map((series, index) => {
            if (series.type === 'bar') {
              return (
                <Bar
                  key={series.key}
                  dataKey={series.key}
                  name={series.label}
                  stackId={isStacked ? 'stack' : undefined}
                  fill={series.color}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={30}
                />
              );
            }
            if (series.type === 'area') {
              return (
                <Area
                  key={series.key}
                  type="monotone"
                  dataKey={series.key}
                  name={series.label}
                  stroke={series.color}
                  strokeWidth={2}
                  fill={`url(#${gradientId}-${index})`}
                  connectNulls
                  dot={false}
                  activeDot={{ r: 3 }}
                />
              );
            }
            return (
              <Line
                key={series.key}
                type="monotone"
                dataKey={series.key}
                name={series.label}
                stroke={series.color}
                strokeWidth={2}
                dot={{ r: 2, strokeWidth: 0, fill: series.color }}
                activeDot={{ r: 3.5 }}
                connectNulls
              />
            );
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Compact placeholder shown while widget data loads. */
export function WidgetChartSkeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-[220px] w-full rounded-lg', className)} aria-hidden="true" />;
}

export { SERIES_COLORS };
