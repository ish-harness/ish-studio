import type { EvalResult } from '../../api/studio/types';
import { Badge } from '../../components/ui/Badge';
import { formatScoreValue, scoreTone } from './utils';

/** Compact score pill for evaluator results with a detailed tooltip. */
export function ScoreBadge({
  label,
  result,
  showLabel = true,
}: {
  label?: string;
  result: EvalResult;
  showLabel?: boolean;
}) {
  const tone = scoreTone(result);
  const text = formatScoreValue(result);
  const title = [
    label ? `${label}: ${text}` : text,
    result.error ? `Error: ${result.error}` : '',
    result.reasoning ? result.reasoning : '',
  ]
    .filter(Boolean)
    .join(' — ');
  return (
    <Badge tone={tone} title={title} className="max-w-[230px]">
      <span className="truncate">
        {showLabel && label ? `${label}: ` : ''}
        {text}
      </span>
    </Badge>
  );
}
