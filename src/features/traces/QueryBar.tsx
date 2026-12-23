import { Bookmark, BookmarkPlus, Braces, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRepoList } from '../../api/studio/hooks';
import { savedViewsRepo } from '../../api/studio/repos';
import type { SavedView } from '../../api/studio/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dialog, DialogContent } from '../../components/ui/Dialog';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '../../components/ui/Dropdown';
import { Field, Input, Select } from '../../components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/Overlay';
import { toast } from '../../app/store';
import { cn } from '../../lib/cn';
import { uid } from '../../lib/id';
import {
  QUERY_SUGGESTIONS,
  SCOPE_LABELS,
  TRACE_SHORTCUTS,
  chipToString,
  parseTraceQuery,
  serializeTraceQuery,
  type TraceScope,
  type TraceViewMode,
} from '../../lib/queryChips';

export interface QueryBarProps {
  value: string;
  onChange: (next: string) => void;
  scope: TraceScope;
  onScopeChange: (scope: TraceScope) => void;
  viewMode: TraceViewMode;
  onApplyView: (view: SavedView) => void;
}

/** Query-chip search bar with shortcuts, suggestions, and saved views. */
export function QueryBar({ value, onChange, scope, onScopeChange, viewMode, onApplyView }: QueryBarProps) {
  const [draft, setDraft] = useState(value);
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const committed = useRef(value);
  const { items: savedViews } = useRepoList(savedViewsRepo);

  // Pull in external changes (saved view applied, clear all, URL change).
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setDraft(value);
    }
  }, [value]);

  // Debounced commit while typing.
  useEffect(() => {
    if (draft === value) return;
    const timer = window.setTimeout(() => {
      if (draft !== committed.current) {
        committed.current = draft;
        onChange(draft);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [draft, value, onChange]);

  const commit = (next: string) => {
    committed.current = next;
    if (next !== value) onChange(next);
  };

  const parsed = useMemo(() => parseTraceQuery(value, scope), [value, scope]);

  const insertToken = (token: string) => {
    const base = draft.trim();
    const next = base ? `${base} ${token}` : token;
    setDraft(next);
    commit(next);
  };

  const removeChip = (index: number) => {
    const next = serializeTraceQuery({
      chips: parsed.chips.filter((_, i) => i !== index),
      freeText: parsed.freeText,
    });
    setDraft(next);
    commit(next);
  };

  const applySavedView = (view: SavedView) => {
    const next = view.query ?? '';
    setDraft(next);
    committed.current = next;
    onApplyView(view);
  };

  const saveView = async () => {
    const name = viewName.trim();
    if (!name) return;
    await savedViewsRepo.put({
      id: uid('sv'),
      name,
      viewMode,
      query: value.trim(),
      createdAt: Date.now(),
    });
    setViewName('');
    setSaveOpen(false);
    toast('Saved view created', { description: name, tone: 'success' });
  };

  const hasFilters = parsed.chips.length > 0 || parsed.freeText.length > 0;

  return (
    <div className="mb-3 rounded-xl border border-line bg-surface p-2.5 shadow-card">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Select
            aria-label="Query scope"
            value={scope}
            onChange={(event) => onScopeChange(event.target.value as TraceScope)}
            className="w-[124px] shrink-0 sm:w-[136px]"
          >
            {(Object.keys(SCOPE_LABELS) as TraceScope[]).map((key) => (
              <option key={key} value={key}>
                {SCOPE_LABELS[key]}
              </option>
            ))}
          </Select>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commit(draft);
                } else if (event.key === 'Escape') {
                  setDraft(value);
                }
              }}
              placeholder='status:error latency:>2s tokens:>5k "refund request"'
              aria-label="Trace query"
              className="pl-8 pr-8 font-mono text-[12px]"
              spellCheck={false}
              autoComplete="off"
            />
            {draft && (
              <button
                type="button"
                aria-label="Clear query"
                onClick={() => {
                  setDraft('');
                  commit('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="xs" aria-label="Query syntax help">
                <Braces className="h-3.5 w-3.5" /> Syntax
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[min(360px,calc(100vw-2rem))]">
              <p className="mb-1 text-xs font-semibold text-fg">Query syntax</p>
              <p className="mb-2 text-[11px] leading-snug text-fg-3">Combine filters with spaces. Click an example to add it.</p>
              <div className="max-h-72 space-y-2.5 overflow-auto pr-1">
                {QUERY_SUGGESTIONS.map((group) => (
                  <div key={group.key}>
                    <p className="text-[11px] font-medium text-fg-2">
                      {group.key} <span className="font-normal text-fg-3">· {group.hint}</span>
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {group.examples.map((example) => (
                        <button
                          key={example}
                          type="button"
                          onClick={() => insertToken(example)}
                          className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] text-fg-2 transition-colors hover:border-accent hover:text-accent"
                        >
                          {example}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="xs">
                <Bookmark className="h-3.5 w-3.5" /> Saved views
              </Button>
            </DropdownTrigger>
            <DropdownContent align="start" className="min-w-[250px]">
              <DropdownLabel>Saved views</DropdownLabel>
              {savedViews.length === 0 && <p className="px-2.5 py-2 text-[11.5px] text-fg-3">No saved views yet.</p>}
              {savedViews.map((view) => (
                <DropdownItem
                  key={view.id}
                  onSelect={(event) => {
                    event.preventDefault();
                    applySavedView(view);
                  }}
                >
                  <Bookmark className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{view.name}</span>
                    <span className="block truncate font-mono text-[10px] text-fg-3">
                      {view.viewMode} · {view.query || 'all traces'}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete saved view ${view.name}`}
                    className="rounded p-1 text-fg-3 transition-colors hover:bg-bad-soft hover:text-bad"
                    onClick={async (event) => {
                      event.stopPropagation();
                      await savedViewsRepo.remove(view.id);
                      toast('Saved view deleted');
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </DropdownItem>
              ))}
              <DropdownSeparator />
              <DropdownItem onSelect={() => setSaveOpen(true)}>
                <BookmarkPlus className="h-3.5 w-3.5" /> Save current view…
              </DropdownItem>
            </DropdownContent>
          </DropdownMenu>

          <Button variant="secondary" size="xs" onClick={() => setSaveOpen(true)}>
            <BookmarkPlus className="h-3.5 w-3.5" /> Save view
          </Button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-fg-3">Shortcuts</span>
        {TRACE_SHORTCUTS.map((shortcut) => {
          const active = value.trim() === shortcut.query;
          return (
            <button
              key={shortcut.id}
              type="button"
              title={shortcut.description}
              onClick={() => {
                const next = active ? '' : shortcut.query;
                setDraft(next);
                commit(next);
              }}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                active
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line bg-surface-2 text-fg-2 hover:border-line-strong hover:text-fg',
              )}
            >
              {shortcut.label}
            </button>
          );
        })}
      </div>

      {hasFilters && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-fg-3">Filters</span>
          {parsed.chips.map((chip, index) => (
            <Badge key={`${chipToString(chip)}-${index}`} tone="accent" className="gap-1 pr-1 font-mono">
              {chipToString(chip)}
              <button
                type="button"
                aria-label={`Remove filter ${chipToString(chip)}`}
                onClick={() => removeChip(index)}
                className="rounded-full p-0.5 transition-colors hover:bg-accent/20"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </Badge>
          ))}
          {parsed.freeText && <Badge tone="neutral">“{parsed.freeText}”</Badge>}
          <button
            type="button"
            onClick={() => {
              setDraft('');
              commit('');
            }}
            className="ml-1 text-[11px] font-medium text-accent hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent
          title="Save current view"
          description={`Saves the ${viewMode} view and its query so you can return to it later.`}
          size="sm"
          footer={
            <>
              <Button variant="secondary" onClick={() => setSaveOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={saveView} disabled={!viewName.trim()}>
                Save view
              </Button>
            </>
          }
        >
          <Field label="View name" htmlFor="saved-view-name" required>
            <Input
              id="saved-view-name"
              value={viewName}
              onChange={(event) => setViewName(event.target.value)}
              placeholder="e.g. Slow support errors"
              autoFocus
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void saveView();
                }
              }}
            />
          </Field>
          <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2 font-mono text-[11px] text-fg-3">
            {value.trim() || 'No query (all traces)'}
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
