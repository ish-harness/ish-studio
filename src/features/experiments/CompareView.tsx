import { useMemo, useState } from 'react';
import { Download, GitCompare, Sparkles } from 'lucide-react';
import type { Dataset, Evaluator, Experiment } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge, StatusBadge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, SectionHeader } from '../../components/ui/Card';
import { Checkbox, Switch } from '../../components/ui/Checkbox';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '../../components/ui/Dropdown';
import { EmptyState } from '../../components/ui/EmptyState';
import { Segmented } from '../../components/ui/Segmented';
import { cn } from '../../lib/cn';
import { downloadText, toCsv } from '../../lib/csv';
import { wordDiff } from '../../lib/diff';
import { formatCost, formatMs, formatPercent, formatTokens, truncate } from '../../lib/format';
import { ScoreBadge } from './ScoreBadge';
import {
  aggregateExperiment,
  buildComparisonRows,
  formatDeltaCost,
  formatDeltaMs,
  formatDeltaPct,
  type Aggregate,
} from './utils';

type RowFilter = 'all' | 'regressions' | 'improvements' | 'disagreements';

export interface CompareViewProps {
  experiments: Experiment[];
  datasets: Dataset[];
  evaluators: Evaluator[];
  compareIds: string[];
  onChangeCompareIds: (ids: string[]) => void;
  onLoadStarter?: () => void;
}

function DeltaChip({ text, good }: { text: string; good: boolean | null }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold',
        good == null ? 'bg-surface-3 text-fg-2' : good ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad',
      )}
    >
      {text}
    </span>
  );
}

function DiffText({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => wordDiff(before, after), [before, after]);
  return (
    <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-fg-2">
      {parts.map((part, index) =>
        part.type === 'same' ? (
          <span key={index}>{part.text}</span>
        ) : part.type === 'add' ? (
          <span key={index} className="rounded bg-ok-soft px-0.5 text-ok" title="Added compared with baseline">
            {part.text}
          </span>
        ) : (
          <span key={index} className="rounded bg-bad-soft px-0.5 text-bad line-through" title="Only in the baseline output">
            {part.text}
          </span>
        ),
      )}
    </p>
  );
}

function SummaryCard({
  experiment,
  aggregate,
  baselineAggregate,
  isBaseline,
  datasetName,
}: {
  experiment: Experiment;
  aggregate: Aggregate;
  baselineAggregate?: Aggregate;
  isBaseline: boolean;
  datasetName: string;
}) {
  const base = baselineAggregate;
  const scoreDiff =
    !isBaseline && base && base.avgScore != null && aggregate.avgScore != null ? aggregate.avgScore - base.avgScore : null;
  const latencyDiff =
    !isBaseline && base && base.p95LatencyMs != null && aggregate.p95LatencyMs != null
      ? aggregate.p95LatencyMs - base.p95LatencyMs
      : null;
  const costDiff =
    !isBaseline && base && base.meanCostUsd != null && aggregate.meanCostUsd != null
      ? aggregate.meanCostUsd - base.meanCostUsd
      : null;
  const latencyPct = latencyDiff != null && base?.p95LatencyMs ? latencyDiff / base.p95LatencyMs : null;
  const costPct = costDiff != null && base?.meanCostUsd ? costDiff / base.meanCostUsd : null;

  const badges: { tone: BadgeTone; label: string }[] = [];
  if (scoreDiff != null) {
    if (scoreDiff <= -0.01) badges.push({ tone: 'bad', label: `Score regressed ${formatDeltaPct(scoreDiff)}` });
    else if (scoreDiff >= 0.01) badges.push({ tone: 'ok', label: `Score improved ${formatDeltaPct(scoreDiff)}` });
    else badges.push({ tone: 'neutral', label: 'Score unchanged' });
  }
  if (latencyPct != null) {
    const pct = Math.round(latencyPct * 100);
    if (pct > 10) badges.push({ tone: 'bad', label: `P95 latency +${pct}%` });
    else if (pct < -10) badges.push({ tone: 'ok', label: `P95 latency ${pct}%` });
  }
  if (costPct != null) {
    const pct = Math.round(costPct * 100);
    if (pct > 10) badges.push({ tone: 'warn', label: `Cost +${pct}%` });
    else if (pct < -10) badges.push({ tone: 'ok', label: `Cost ${pct}%` });
  }

  return (
    <Card className="flex min-w-0 flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[13px] font-semibold text-fg" title={experiment.name}>
            {experiment.name}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-fg-3">
            {datasetName} · {experiment.split}
          </p>
        </div>
        <StatusBadge status={experiment.status} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {isBaseline && <Badge tone="accent">Baseline</Badge>}
        {badges.map((badge) => (
          <Badge key={badge.label} tone={badge.tone}>
            {badge.label}
          </Badge>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-fg-3">Avg score</p>
          <p className="mt-0.5 text-[18px] font-semibold leading-tight text-fg">
            {aggregate.avgScore == null ? '—' : formatPercent(aggregate.avgScore)}
          </p>
          <div className="mt-1 min-h-[18px]">
            {scoreDiff != null && <DeltaChip text={formatDeltaPct(scoreDiff)} good={scoreDiff > 0 ? true : scoreDiff < 0 ? false : null} />}
          </div>
        </div>
        <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-fg-3">P95 latency</p>
          <p className="mt-0.5 truncate text-[18px] font-semibold leading-tight text-fg">{formatMs(aggregate.p95LatencyMs)}</p>
          <div className="mt-1 min-h-[18px]">
            {latencyDiff != null && (
              <DeltaChip text={formatDeltaMs(latencyDiff)} good={latencyDiff < 0 ? true : latencyDiff > 0 ? false : null} />
            )}
          </div>
        </div>
        <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-fg-3">Cost / run</p>
          <p className="mt-0.5 truncate text-[18px] font-semibold leading-tight text-fg">{formatCost(aggregate.meanCostUsd)}</p>
          <div className="mt-1 min-h-[18px]">
            {costDiff != null && (
              <DeltaChip text={formatDeltaCost(costDiff)} good={costDiff < 0 ? true : costDiff > 0 ? false : null} />
            )}
          </div>
        </div>
      </div>

      <p className="mt-2.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-fg-3">
        <span>{aggregate.rows} rows</span>
        <span aria-hidden="true">·</span>
        <span>pass {aggregate.passRate == null ? '—' : formatPercent(aggregate.passRate)}</span>
        <span aria-hidden="true">·</span>
        <span>tokens {formatTokens(aggregate.meanTokens)}</span>
        <span aria-hidden="true">·</span>
        <span>total {formatCost(aggregate.totalCostUsd)}</span>
      </p>
    </Card>
  );
}

export function CompareView({ experiments, datasets, evaluators, compareIds, onChangeCompareIds, onLoadStarter }: CompareViewProps) {
  const [filter, setFilter] = useState<RowFilter>('all');
  const [highlight, setHighlight] = useState(true);

  const ordered = useMemo(
    () => compareIds.map((id) => experiments.find((experiment) => experiment.id === id)).filter((entry): entry is Experiment => Boolean(entry)),
    [compareIds, experiments],
  );
  const baseline = ordered[0];
  const compatible = useMemo(
    () => (baseline ? ordered.filter((experiment) => experiment.datasetId === baseline.datasetId) : []),
    [ordered, baseline],
  );
  const ignored = useMemo(
    () => (baseline ? ordered.filter((experiment) => experiment.datasetId !== baseline.datasetId) : []),
    [ordered, baseline],
  );

  const datasetName = (id: string) => datasets.find((dataset) => dataset.id === id)?.name ?? id;
  const evaluatorName = useMemo(() => {
    const map = new Map(evaluators.map((evaluator) => [evaluator.id, evaluator.name]));
    return (id: string) => map.get(id) ?? id;
  }, [evaluators]);

  const experimentsAgg = useMemo(() => {
    const map = new Map<string, Aggregate>();
    for (const experiment of experiments) map.set(experiment.id, aggregateExperiment(experiment));
    return map;
  }, [experiments]);

  const rows = useMemo(() => buildComparisonRows(compatible), [compatible]);

  const rowClassification = useMemo(() => {
    if (!compatible.length) return new Map<string, { regression: boolean; improvement: boolean; disagreement: boolean }>();
    const baseId = compatible[0].id;
    const otherIds = compatible.slice(1).map((experiment) => experiment.id);
    const map = new Map<string, { regression: boolean; improvement: boolean; disagreement: boolean }>();
    for (const row of rows) {
      const baseScore = row.cells[baseId]?.avgScore ?? null;
      const otherScores = otherIds
        .map((id) => row.cells[id]?.avgScore ?? null)
        .filter((value): value is number => value != null);
      const regression = baseScore != null && otherScores.some((value) => value < baseScore - 0.05);
      const improvement = baseScore != null && otherScores.some((value) => value > baseScore + 0.05);
      const allScores = [baseScore, ...otherScores].filter((value): value is number => value != null);
      const disagreement = allScores.length > 1 && Math.max(...allScores) - Math.min(...allScores) >= 0.2;
      map.set(row.exampleId, { regression, improvement, disagreement });
    }
    return map;
  }, [rows, compatible]);

  const counts = useMemo(() => {
    let regressions = 0;
    let improvements = 0;
    let disagreements = 0;
    for (const value of rowClassification.values()) {
      if (value.regression) regressions++;
      if (value.improvement) improvements++;
      if (value.disagreement) disagreements++;
    }
    return { regressions, improvements, disagreements };
  }, [rowClassification]);

  const filteredRows = useMemo(() => {
    if (filter === 'all') return rows;
    return rows.filter((row) => {
      const value = rowClassification.get(row.exampleId);
      if (!value) return false;
      if (filter === 'regressions') return value.regression;
      if (filter === 'improvements') return value.improvement;
      return value.disagreement;
    });
  }, [rows, filter, rowClassification]);

  function toggleCompare(id: string) {
    if (compareIds.includes(id)) {
      onChangeCompareIds(compareIds.filter((entry) => entry !== id));
      return;
    }
    if (compareIds.length >= 4) {
      toast('Compare up to 4 experiments', { description: 'Remove one before adding another.', tone: 'info' });
      return;
    }
    onChangeCompareIds([...compareIds, id]);
  }

  function exportComparison(format: 'json' | 'csv') {
    if (!compatible.length) return;
    if (format === 'json') {
      const payload = {
        dataset: datasetName(compatible[0].datasetId),
        baseline: compatible[0].name,
        generatedAt: new Date().toISOString(),
        experiments: compatible.map((experiment) => ({
          id: experiment.id,
          name: experiment.name,
          aggregate: experimentsAgg.get(experiment.id),
        })),
        rows: filteredRows.map((row) => ({
          example_id: row.exampleId,
          input: row.input,
          reference_output: row.referenceOutput ?? null,
          results: compatible.map((experiment) => {
            const cell = row.cells[experiment.id];
            return {
              experiment: experiment.name,
              output: cell?.output ?? null,
              error: cell?.error ?? null,
              avg_score: cell?.avgScore ?? null,
              latency_ms: cell?.latencyMs ?? null,
              scores: Object.fromEntries(
                Object.entries(cell?.scores ?? {}).map(([evaluatorId, result]) => [
                  evaluatorName(evaluatorId),
                  { value: result.value, numeric: result.numeric, reasoning: result.reasoning ?? null, error: result.error ?? null },
                ]),
              ),
            };
          }),
        })),
      };
      downloadText('experiment-comparison.json', JSON.stringify(payload, null, 2), 'application/json');
    } else {
      const flat = filteredRows.map((row) => {
        const record: Record<string, unknown> = {
          example_id: row.exampleId,
          input: row.input,
          reference_output: row.referenceOutput ?? '',
        };
        for (const experiment of compatible) {
          const cell = row.cells[experiment.id];
          record[`${experiment.name} — output`] = cell?.error ? `ERROR: ${cell.error}` : cell?.output ?? '';
          record[`${experiment.name} — avg score`] = cell?.avgScore != null ? `${(cell.avgScore * 100).toFixed(1)}%` : '';
          for (const [evaluatorId, result] of Object.entries(cell?.scores ?? {})) {
            record[`${experiment.name} — ${evaluatorName(evaluatorId)}`] = result.error
              ? `error: ${result.error}`
              : typeof result.value === 'boolean'
                ? result.value
                  ? 'pass'
                  : 'fail'
                : String(result.value);
          }
        }
        return record;
      });
      downloadText('experiment-comparison.csv', toCsv(flat), 'text/csv;charset=utf-8');
    }
    toast('Comparison exported', { tone: 'success' });
  }

  const filterOptions: { value: RowFilter; label: string }[] = [
    { value: 'all', label: `All rows (${rows.length})` },
    { value: 'regressions', label: `Regressions (${counts.regressions})` },
    { value: 'improvements', label: `Improvements (${counts.improvements})` },
    { value: 'disagreements', label: `Disagreements (${counts.disagreements})` },
  ];

  const baselineId = compatible[0]?.id;

  return (
    <div className="grid gap-4">
      <Card className="p-4">
        <SectionHeader
          title="Compare experiments"
          description="Pick two to four experiments on the same dataset. The first one you select is the baseline."
          actions={
            <Button variant="ghost" size="sm" onClick={() => onChangeCompareIds([])} disabled={!compareIds.length}>
              Clear selection
            </Button>
          }
        />
        {!experiments.length ? (
          <p className="mt-3 text-xs text-fg-3">No experiments yet. Create one or load starter content first.</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {experiments.map((experiment) => {
              const checked = compareIds.includes(experiment.id);
              return (
                <div
                  key={experiment.id}
                  className={cn(
                    'flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors',
                    checked ? 'border-accent/40 bg-accent-soft/60' : 'border-line bg-surface hover:bg-surface-2',
                  )}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggleCompare(experiment.id)}
                    aria-label={`Compare ${experiment.name}`}
                  />
                  <button
                    type="button"
                    onClick={() => toggleCompare(experiment.id)}
                    className="min-w-0 max-w-[220px] text-left focus-visible:outline-none"
                  >
                    <span className="block truncate text-xs font-medium text-fg">{experiment.name}</span>
                    <span className="block truncate text-[10.5px] text-fg-3">
                      {datasetName(experiment.datasetId)} · {experiment.results.length} rows
                    </span>
                  </button>
                  {experiment.id === baselineId && <Badge tone="accent">Baseline</Badge>}
                </div>
              );
            })}
          </div>
        )}
        {ignored.length > 0 && (
          <p className="mt-3 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[11.5px] leading-relaxed text-warn">
            Ignored {ignored.length} experiment{ignored.length === 1 ? '' : 's'} from another dataset ({ignored.map((entry) => entry.name).join(', ')}). Only
            experiments on “{datasetName(baseline.datasetId)}” are compared.
          </p>
        )}
      </Card>

      {!experiments.length ? (
        <EmptyState
          icon={<GitCompare className="h-5 w-5" />}
          title="No experiments to compare"
          description="Create an experiment or load starter content, then pick two experiments to compare side by side."
          action={
            onLoadStarter ? (
              <Button variant="secondary" onClick={onLoadStarter}>
                <Sparkles className="h-3.5 w-3.5" /> Load starter content
              </Button>
            ) : undefined
          }
        />
      ) : compatible.length < 2 ? (
        <EmptyState
          compact
          icon={<GitCompare className="h-4.5 w-4.5" />}
          title="Pick at least two experiments on the same dataset"
          description="Use the checkboxes above. Select two or more experiments; comparisons show score, latency, and cost deltas against the baseline plus row-level diffs."
        />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {compatible.map((experiment, index) => (
              <SummaryCard
                key={experiment.id}
                experiment={experiment}
                aggregate={experimentsAgg.get(experiment.id) ?? aggregateExperiment(experiment)}
                baselineAggregate={index === 0 ? undefined : experimentsAgg.get(baselineId)}
                isBaseline={index === 0}
                datasetName={datasetName(experiment.datasetId)}
              />
            ))}
          </div>

          <Card className="min-w-0 p-4">
            <SectionHeader
              title="Row-by-row comparison"
              description={`${filteredRows.length} of ${rows.length} rows · differences are highlighted against ${compatible[0].name}`}
              actions={
                <DropdownMenu>
                  <DropdownTrigger asChild>
                    <Button variant="secondary" size="sm">
                      <Download className="h-3.5 w-3.5" /> Export
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent align="end">
                    <DropdownItem onSelect={() => exportComparison('json')}>Export JSON</DropdownItem>
                    <DropdownItem onSelect={() => exportComparison('csv')}>Export CSV</DropdownItem>
                  </DropdownContent>
                </DropdownMenu>
              }
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <Segmented
                options={filterOptions}
                value={filter}
                onChange={setFilter}
                ariaLabel="Filter comparison rows"
              />
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] text-fg-2">Highlight differences</span>
                <Switch checked={highlight} onCheckedChange={setHighlight} aria-label="Highlight output differences" />
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <EmptyState
                compact
                className="mt-3"
                title="No rows match this filter"
                description="Try “All rows” to see the full comparison."
              />
            ) : (
              <div className="mt-3 overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-[12.5px]">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 w-[270px] min-w-[250px] border-b border-line bg-surface-2 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-fg-3">
                        Example
                      </th>
                      {compatible.map((experiment, index) => (
                        <th
                          key={experiment.id}
                          className="min-w-[260px] border-b border-line bg-surface-2 px-3 py-2 align-top text-[10.5px] font-semibold uppercase tracking-[0.06em] text-fg-3"
                        >
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate normal-case tracking-normal text-fg" title={experiment.name}>
                              {experiment.name}
                            </span>
                            {index === 0 && <Badge tone="accent">Baseline</Badge>}
                          </span>
                          <span className="mt-0.5 block font-normal normal-case tracking-normal text-fg-3">
                            {experiment.variants[0] ? `${experiment.variants[0].provider}/${experiment.variants[0].model}` : experiment.split}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => (
                      <tr key={row.exampleId} className="align-top">
                        <td className="sticky left-0 z-[1] border-b border-line bg-surface px-3 py-2.5 align-top">
                          <p className="font-mono text-[10.5px] text-fg-3">{row.exampleId}</p>
                          <p className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-fg">
                            {truncate(row.input, 260) || '—'}
                          </p>
                          {row.referenceOutput && (
                            <p className="mt-1.5 text-[11px] leading-relaxed text-fg-3">
                              <span className="font-medium text-fg-2">Reference:</span> {truncate(row.referenceOutput, 180)}
                            </p>
                          )}
                        </td>
                        {compatible.map((experiment) => {
                          const cell = row.cells[experiment.id];
                          const baseCell = baselineId ? row.cells[baselineId] : undefined;
                          const isBaseline = experiment.id === baselineId;
                          return (
                            <td key={experiment.id} className="border-b border-line px-3 py-2.5 align-top">
                              {!cell || !cell.present ? (
                                <span className="text-xs text-fg-3">Not in this experiment</span>
                              ) : cell.error ? (
                                <p className="rounded-lg border border-bad/30 bg-bad-soft px-2.5 py-2 text-xs text-bad">{cell.error}</p>
                              ) : (
                                <>
                                  {highlight && !isBaseline && baseCell?.present && !baseCell.error && baseCell.output && cell.output !== baseCell.output ? (
                                    <DiffText before={baseCell.output} after={cell.output} />
                                  ) : (
                                    <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-fg-2">
                                      {cell.output || '—'}
                                    </p>
                                  )}
                                  {Object.keys(cell.scores).length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1">
                                      {Object.entries(cell.scores).map(([evaluatorId, result]) => (
                                        <ScoreBadge key={evaluatorId} label={evaluatorName(evaluatorId)} result={result} />
                                      ))}
                                    </div>
                                  )}
                                  <p className="mt-1.5 text-[10.5px] text-fg-3">
                                    Row score {cell.avgScore == null ? '—' : formatPercent(cell.avgScore)} · {formatMs(cell.latencyMs)}
                                  </p>
                                </>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
