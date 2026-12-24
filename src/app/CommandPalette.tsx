import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Activity,
  ArrowRight,
  Bookmark,
  Braces,
  Database,
  Download,
  LogOut,
  Moon,
  Search,
  Sparkles,
  Sun,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { useRepoList } from '../api/studio/hooks';
import { exportStudioJson, importStudioData } from '../api/studio/idb';
import { datasetsRepo, promptsRepo, savedViewsRepo } from '../api/studio/repos';
import { seedStarterData } from '../api/studio/seed';
import { Dialog, DialogContent } from '../components/ui/Dialog';
import { cn } from '../lib/cn';
import { downloadText } from '../lib/csv';
import { truncate } from '../lib/format';
import { ALL_NAV_ITEMS } from './nav';
import { toast, useAuth, useTheme } from './store';

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  keywords?: string;
  run: () => void;
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const { signOut } = useAuth();
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const { items: prompts } = useRepoList(promptsRepo);
  const { items: datasets } = useRepoList(datasetsRepo);
  const { items: savedViews } = useRepoList(savedViewsRepo);

  const tracesQuery = useQuery({
    queryKey: ['palette', 'traces'],
    queryFn: () => api.traces.list({ limit: 25, sort: 'start_time' }),
    enabled: open,
    staleTime: 20000,
  });

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlighted(0);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const go = (to: string, search?: Record<string, unknown>) => {
    onOpenChange(false);
    navigate({ to, search: search ?? {} } as never);
  };

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    for (const nav of ALL_NAV_ITEMS) {
      list.push({
        id: `nav-${nav.to}`,
        group: 'Navigate',
        label: nav.label,
        hint: nav.description,
        icon: <nav.icon className="h-4 w-4" />,
        keywords: 'go open page',
        run: () => go(nav.to),
      });
    }
    for (const trace of tracesQuery.data?.traces ?? []) {
      list.push({
        id: `trace-${trace.trace_id}`,
        group: 'Traces',
        label: truncate(trace.input_prompt || trace.trace_id, 70),
        hint: `${trace.agent_name ?? 'agent'} · ${trace.status ?? 'unknown'} · ${trace.trace_id.slice(0, 8)}`,
        icon: <Activity className="h-4 w-4" />,
        keywords: `trace run ${trace.trace_id} ${trace.agent_name ?? ''}`,
        run: () => go('/traces', { trace: trace.trace_id }),
      });
    }
    for (const prompt of prompts) {
      list.push({
        id: `prompt-${prompt.id}`,
        group: 'Prompts',
        label: prompt.name,
        hint: prompt.description,
        icon: <Braces className="h-4 w-4" />,
        keywords: `prompt template ${prompt.tags.join(' ')}`,
        run: () => go('/prompts', { prompt: prompt.id }),
      });
    }
    for (const dataset of datasets) {
      list.push({
        id: `dataset-${dataset.id}`,
        group: 'Datasets',
        label: dataset.name,
        hint: `${dataset.kind} · ${dataset.splits.join(', ')}`,
        icon: <Database className="h-4 w-4" />,
        keywords: 'dataset examples',
        run: () => go('/datasets', { dataset: dataset.id }),
      });
    }
    for (const view of savedViews) {
      list.push({
        id: `view-${view.id}`,
        group: 'Saved views',
        label: view.name,
        hint: `${view.viewMode} · ${view.query}`,
        icon: <Bookmark className="h-4 w-4" />,
        keywords: 'saved view filter traces',
        run: () => go('/traces', { view: view.viewMode, q: view.query }),
      });
    }
    list.push(
      {
        id: 'action-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        icon: theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
        keywords: 'theme dark light appearance',
        run: () => {
          onOpenChange(false);
          toggleTheme();
        },
      },
      {
        id: 'action-seed',
        group: 'Actions',
        label: 'Load starter content',
        hint: 'Datasets, prompts, evaluators, dashboards, queues',
        icon: <Sparkles className="h-4 w-4" />,
        keywords: 'seed sample starter demo data',
        run: async () => {
          onOpenChange(false);
          try {
            let traceIds: string[] = [];
            try {
              const result = await api.traces.list({ limit: 5, sort: 'start_time' });
              traceIds = result.traces.map((trace) => trace.trace_id);
            } catch {
              // annotations can be loaded without server traces
            }
            await seedStarterData({ traceIds });
            queryClient.invalidateQueries();
            toast('Starter content loaded', { tone: 'success' });
          } catch (err) {
            toast('Could not load starter content', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
          }
        },
      },
      {
        id: 'action-export',
        group: 'Actions',
        label: 'Export Studio data (JSON)',
        icon: <Download className="h-4 w-4" />,
        keywords: 'backup download json export',
        run: async () => {
          onOpenChange(false);
          try {
            const json = await exportStudioJson();
            downloadText(`ish-studio-export-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
            toast('Studio data exported', { tone: 'success' });
          } catch (err) {
            toast('Export failed', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
          }
        },
      },
      {
        id: 'action-import',
        group: 'Actions',
        label: 'Import Studio data (JSON)',
        hint: 'Merge a Studio export into this browser',
        icon: <Upload className="h-4 w-4" />,
        keywords: 'restore upload json import backup',
        run: async () => {
          onOpenChange(false);
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'application/json,.json';
          input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            try {
              const result = await importStudioData(await file.text());
              queryClient.invalidateQueries();
              toast(`Imported ${result.imported} item${result.imported === 1 ? '' : 's'}`, { tone: 'success' });
            } catch (err) {
              toast('Import failed', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
            }
          };
          input.click();
        },
      },
      {
        id: 'action-signout',
        group: 'Actions',
        label: 'Sign out',
        icon: <LogOut className="h-4 w-4" />,
        keywords: 'logout disconnect',
        run: () => {
          onOpenChange(false);
          signOut();
        },
      },
    );
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracesQuery.data, prompts, datasets, savedViews, theme, navigate, onOpenChange, signOut, toggleTheme, queryClient]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 36);
    return commands
      .filter((command) => `${command.label} ${command.hint ?? ''} ${command.keywords ?? ''} ${command.group}`.toLowerCase().includes(q))
      .slice(0, 40);
  }, [commands, query]);

  useEffect(() => {
    setHighlighted(0);
  }, [query]);

  const grouped = useMemo(() => {
    const groups: { group: string; items: { command: Command; index: number }[] }[] = [];
    filtered.forEach((command, index) => {
      let entry = groups.find((g) => g.group === command.group);
      if (!entry) {
        entry = { group: command.group, items: [] };
        groups.push(entry);
      }
      entry.items.push({ command, index });
    });
    return groups;
  }, [filtered]);

  const runIndex = (index: number) => {
    const command = filtered[index];
    if (command) void command.run();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Command palette"
        hideHeader
        size="md"
        className="!top-[12vh] !translate-y-0 sm:!max-w-xl"
      >
        <div className="-mx-5 -my-4">
          <div className="flex items-center gap-2 border-b border-line px-4">
            <Search className="h-4 w-4 shrink-0 text-fg-3" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setHighlighted((value) => Math.min(filtered.length - 1, value + 1));
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setHighlighted((value) => Math.max(0, value - 1));
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  runIndex(highlighted);
                }
              }}
              placeholder="Search pages, traces, prompts, datasets, actions…"
              aria-label="Search commands"
              className="h-12 min-w-0 flex-1 bg-transparent text-[13.5px] text-fg placeholder:text-fg-3 focus:outline-none"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-list"
              aria-activedescendant={filtered[highlighted] ? `command-${filtered[highlighted].id}` : undefined}
            />
            <span className="kbd hidden sm:inline-flex">Esc</span>
          </div>
          <div id="command-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">
            {grouped.length === 0 && <p className="px-3 py-8 text-center text-xs text-fg-3">No matches for “{query}”.</p>}
            {grouped.map((group) => (
              <div key={group.group} className="mb-1.5">
                <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-fg-3">{group.group}</p>
                {group.items.map(({ command, index }) => {
                  const active = index === highlighted;
                  return (
                    <button
                      key={command.id}
                      id={`command-${command.id}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setHighlighted(index)}
                      onClick={() => runIndex(index)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                        active ? 'bg-accent-soft text-fg' : 'text-fg-2 hover:bg-surface-2',
                      )}
                    >
                      <span className={cn('shrink-0', active ? 'text-accent' : 'text-fg-3')}>{command.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium">{command.label}</span>
                        {command.hint && <span className="block truncate text-[11px] text-fg-3">{command.hint}</span>}
                      </span>
                      {active && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-accent" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 border-t border-line bg-surface-2/60 px-4 py-2 text-[11px] text-fg-3">
            <span className="inline-flex items-center gap-1">
              <span className="kbd">↑</span>
              <span className="kbd">↓</span> navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="kbd">↵</span> open
            </span>
            <span className="ml-auto hidden items-center gap-1 sm:inline-flex">
              <span className="kbd">⌘K</span> toggle
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
