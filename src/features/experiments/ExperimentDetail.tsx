import { useMemo, useState } from 'react';
import { GitCompare, Trash2 } from 'lucide-react';
import type { Dataset, Evaluator, Experiment, ExperimentExampleResult } from '../../api/studio/types';
import { formatCost, formatMs, formatPercent, formatTokens, timeAgo, truncate } from '../../lib/format';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { MetricCard } from '../../components/ui/MetricCard';
import { Spinner } from '../../components/ui/Spinner';
import { ScoreBadge } from './ScoreBadge';
import {
  aggregateExperiment,
  aggregateVariant,
  formatScoreValue,
  rowOutput,
  rowScores,
} from './utils';

export interface ExperimentDetailProps {
  experiment: Experiment;
  dataset?: Dataset;
  evaluators: Evaluator[];
  expectedCount?: number;
  onDelete: () => void;
  onCompare: () => void;
}

export function ExperimentDetail({
  experiment,
  dataset,
  evaluators,
  expectedCount,
  onDelete,
  onCompare,
}: ExperimentDetailProps) {
  const [openRow, setOpenRow] = useState<ExperimentExampleResult | null>(null);
  const agg = useMemo(() => aggregateExperiment(experiment), [experiment]);
  const variantStats = useMemo(
    () => experiment.variants.map((variant) => ({ variant, agg: aggregateVariant(experiment, variant.id) })),
    [experiment],
  );
  const evaluatorName = useMemo(() => {
    const map = new Map(evaluators.map((evaluator) => [evaluator.id, evaluator.name]));
    return (id: string) => map.get(id) ?? id;
  }, [evaluators]);
  const variantIds = experiment.variants.map((variant) => variant.id);

  const durationNote = experiment.completedAt ? ` · finished in ${formatMs(experiment.completedAt - experiment.createdAt)}` : '';
  const running = experiment.status === 'running' || experiment.status === 'pending';

  return (
    <div className="min-w-0">
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-[16px] font-semibold tracking-[-0.01em] text-fg">{experiment.name}</h2>
              <StatusBadge status={experiment.status} />
              <Badge tone="outline">{experiment.source === 'studio' ? 'Studio run' : 'Imported'}</Badge>
            </div>
            <p className="mt-1 text-xs text-fg-3">
              {dataset?.name ?? experiment.datasetId} · split {experiment.split} · created {timeAgo(experiment.createdAt / 1000)}
              {durationNote}
            </p>
            {experiment.description && (
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-fg-2">{experiment.description}</p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={onCompare} disabled={!experiment.results.length}>
              <GitCompare className="h-3.5 w-3.5" /> Compare
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Delete experiment" title="Delete experiment" onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {experiment.error && (
          <p className="mt-3 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
            {experiment.error}
          </p>
        )}

        {running && (
          <div className="mt-3 rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Spinner label={`Running — ${experiment.results.length} of ${expectedCount ?? '?'} examples evaluated`} />
              {expectedCount ? (
                <span className="text-[11px] text-fg-3">
                  {Math.min(100, Math.round((experiment.results.length / Math.max(1, expectedCount)) * 100))}%
                </span>
              ) : null}
            </div>
            {expectedCount ? (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-300"
                  style={{ width: `${Math.min(100, (experiment.results.length / Math.max(1, expectedCount)) * 100)}%` }}
                />
              </div>
            ) : null}
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <MetricCard
            label="Avg score"
            value={agg.avgScore == null ? '—' : formatPercent(agg.avgScore)}
            hint={`${agg.rows} example${agg.rows === 1 ? '' : 's'}`}
          />
          <MetricCard
            label="Pass rate"
            value={agg.passRate == null ? '—' : formatPercent(agg.passRate)}
            hint="score ≥ 50%"
          />
          <MetricCard
            label="Mean latency"
            value={formatMs(agg.meanLatencyMs)}
            hint={`P95 ${formatMs(agg.p95LatencyMs)}`}
          />
          <MetricCard label="Mean tokens" value={formatTokens(agg.meanTokens)} />
          <MetricCard label="Mean cost / run" value={formatCost(agg.meanCostUsd)} />
          <MetricCard
            label="Total cost"
            value={formatCost(agg.totalCostUsd)}
            hint={agg.errors ? `${agg.errors} output error${agg.errors === 1 ? '' : 's'}` : undefined}
          />
        </div>

        {variantStats.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 text-xs font-semibold text-fg-2">Variants</h3>
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="table-base min-w-[640px]">
                <thead>
                  <tr>
                    <th>Variant</th>
                    <th>Model</th>
                    <th>Outputs</th>
                    <th>Avg score</th>
                    <th>Errors</th>
                    <th>Mean latency</th>
                    <th>Mean tokens</th>
                    <th>Mean cost</th>
                  </tr>
                </thead>
                <tbody>
                  {variantStats.map(({ variant, agg: variantAgg }) => (
                    <tr key={variant.id}>
                      <td className="font-medium text-fg">{variant.name}</td>
                      <td className="font-mono text-[11.5px]">
                        {variant.provider}/{variant.model}
                        {variant.temperature != null ? ` · T ${variant.temperature}` : ''}
                      </td>
                      <td>{variantAgg.outputs}</td>
                      <td>{variantAgg.avgScore == null ? '—' : formatPercent(variantAgg.avgScore)}</td>
                      <td>{variantAgg.errors}</td>
                      <td className="whitespace-nowrap">{formatMs(variantAgg.meanLatencyMs)}</td>
                      <td>{formatTokens(variantAgg.meanTokens)}</td>
                      <td className="whitespace-nowrap">{formatCost(variantAgg.meanCostUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-fg-2">Results</h3>
            <span className="text-[11px] text-fg-3">Select a row to inspect outputs, scores, and reasoning.</span>
          </div>
          {experiment.results.length ? (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="table-base min-w-[900px]">
                <thead>
                  <tr>
                    <th className="w-10">#</th>
                    <th>Input</th>
                    <th>Reference</th>
                    <th>Output</th>
                    <th>Evaluators</th>
                    <th>Latency</th>
                    <th>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {experiment.results.map((row, index) => {
                    const out = rowOutput(row, variantIds[0]);
                    const scores = rowScores(row);
                    return (
                      <tr
                        key={`${row.exampleId}-${index}`}
                        tabIndex={0}
                        onClick={() => setOpenRow(row)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setOpenRow(row);
                          }
                        }}
                        className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                      >
                        <td className="font-mono text-[11px] text-fg-3">{index + 1}</td>
                        <td className="max-w-[220px]">
                          <div className="truncate font-medium text-fg" title={row.input}>
                            {row.input || '—'}
                          </div>
                        </td>
                        <td className="max-w-[170px]">
                          <div className="truncate" title={row.referenceOutput ?? ''}>
                            {row.referenceOutput || '—'}
                          </div>
                        </td>
                        <td className="max-w-[250px]">
                          {out?.error ? (
                            <div className="truncate text-bad" title={out.error}>
                              {out.error}
                            </div>
                          ) : (
                            <div className="truncate text-fg" title={out?.output ?? ''}>
                              {truncate(out?.output ?? '—', 140)}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(scores).length ? (
                              Object.entries(scores).map(([evaluatorId, result]) => (
                                <ScoreBadge key={evaluatorId} label={evaluatorName(evaluatorId)} result={result} />
                              ))
                            ) : (
                              <span className="text-[11px] text-fg-3">No scores</span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap">{formatMs(out?.latencyMs)}</td>
                        <td className="whitespace-nowrap">{formatCost(out?.costUsd)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              compact
              title={running ? 'Waiting for the first result' : 'No results recorded'}
              description={
                running
                  ? 'Each example is written here as soon as it finishes.'
                  : 'Run a new experiment or load starter content from the Experiments list.'
              }
            />
          )}
        </div>
      </Card>

      <Dialog open={Boolean(openRow)} onOpenChange={(open) => { if (!open) setOpenRow(null); }}>
        {openRow && (
          <DialogContent
            title="Example result"
            description={openRow.exampleId}
            size="xl"
            footer={
              <Button variant="primary" onClick={() => setOpenRow(null)}>
                Done
              </Button>
            }
          >
            <div className="grid gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-3">Input</p>
                <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 text-[12px] leading-relaxed text-fg-2">
                  {openRow.input || '—'}
                </pre>
              </div>
              {openRow.referenceOutput && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-3">Reference output</p>
                  <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 text-[12px] leading-relaxed text-fg-2">
                    {openRow.referenceOutput}
                  </pre>
                </div>
              )}
              {experiment.variants.map((variant) => {
                const out = openRow.outputs[variant.id];
                const scores = openRow.scores?.[variant.id] ?? {};
                return (
                  <section key={variant.id} className="rounded-xl border border-line p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-fg-2">{variant.name}</h3>
                      <span className="text-[11px] text-fg-3">
                        {formatMs(out?.latencyMs)} · {formatTokens(out?.tokens)} tokens · {formatCost(out?.costUsd)}
                      </span>
                    </div>
                    {out?.error ? (
                      <p className="mt-2 rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad">{out.error}</p>
                    ) : (
                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-3 text-[12px] leading-relaxed text-fg-2">
                        {out?.output || '—'}
                      </pre>
                    )}
                    {Object.keys(scores).length > 0 && (
                      <div className="mt-3 grid gap-2">
                        {Object.entries(scores).map(([evaluatorId, result]) => (
                          <div key={evaluatorId} className="rounded-lg border border-line bg-surface-2/50 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-medium text-fg-2">{evaluatorName(evaluatorId)}</span>
                              <ScoreBadge result={result} showLabel={false} />
                              <Badge tone="outline">value {formatScoreValue(result)}</Badge>
                              <span className="text-[11px] text-fg-3">score {formatPercent(result.numeric)}</span>
                            </div>
                            {result.error && <p className="mt-1 text-[11.5px] text-bad">{result.error}</p>}
                            {result.reasoning && <p className="mt-1 text-[11.5px] leading-relaxed text-fg-2">{result.reasoning}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
