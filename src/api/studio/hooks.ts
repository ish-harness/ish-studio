import { useCallback, useEffect, useState } from 'react';
import type { Store } from './idb';

/**
 * Subscribe to a Studio repository. The list refreshes when this tab writes
 * to the store (via the `ish:repo` event) or another tab changes storage.
 */
export function useRepoList<T extends { id: string }>(repo: Store<T>): {
  items: T[];
  loading: boolean;
  reload: () => void;
} {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    repo
      .list()
      .then((list) => {
        if (!active) return;
        setItems(list);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repo, tick]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string }>).detail;
      if (!detail?.name || detail.name === repo.name) setTick((value) => value + 1);
    };
    window.addEventListener('ish:repo', onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener('ish:repo', onChange);
      window.removeEventListener('storage', onChange);
    };
  }, [repo]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  return { items, loading, reload };
}

/** Load one item from a repository by id. */
export function useRepoItem<T extends { id: string }>(
  repo: Store<T>,
  id: string | null | undefined,
): { item: T | undefined; loading: boolean; reload: () => void } {
  const { items, loading, reload } = useRepoList(repo);
  return { item: id ? items.find((entry) => entry.id === id) : undefined, loading, reload };
}
