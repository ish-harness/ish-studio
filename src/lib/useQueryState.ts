import { useCallback } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';

/**
 * Read and write one URL search parameter. Keeps filters, selected trace IDs,
 * and tabs in the address bar so views are shareable and survive reloads.
 */
export function useQueryState<T extends string | number | boolean | undefined>(
  key: string,
  fallback: T,
): [T, (value: T) => void] {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  const raw = search[key];

  let value: T;
  if (raw === undefined || raw === null || raw === '') {
    value = fallback;
  } else if (typeof fallback === 'number') {
    const num = Number(raw);
    value = (Number.isFinite(num) ? num : fallback) as T;
  } else if (typeof fallback === 'boolean') {
    value = (raw === true || raw === 'true' || raw === 1 || raw === '1') as T;
  } else {
    value = String(raw) as T;
  }

  const setValue = useCallback(
    (next: T) => {
      navigate({
        // Stay on the current route and merge the new search value.
        to: '.',
        search: ((prev: Record<string, unknown>) => {
          const merged: Record<string, unknown> = { ...prev };
          if (next === undefined || next === '' || next === null) delete merged[key];
          else merged[key] = next;
          return merged;
        }) as never,
        replace: true,
        resetScroll: false,
      } as never);
    },
    [key, navigate],
  );

  return [value, setValue];
}
