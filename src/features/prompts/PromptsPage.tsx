import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  ArrowDown,
  ArrowUp,
  Braces,
  Code,
  ExternalLink,
  GitCommit,
  History,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { useRepoList } from '../../api/studio/hooks';
import { promptCommitsRepo, promptsRepo } from '../../api/studio/repos';
import { seedStarterData } from '../../api/studio/seed';
import type { Prompt, PromptCommit, PromptMessage, PromptRole, PromptType } from '../../api/studio/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CodeEditor } from '../../components/ui/CodeEditor';
import { CopyButton } from '../../components/ui/CopyButton';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '../../components/ui/Input';
import { Switch } from '../../components/ui/Checkbox';
import { PageHeader } from '../../components/ui/PageHeader';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/Tabs';
import { cn } from '../../lib/cn';
import { diffLines, diffSummary, type DiffLine } from '../../lib/diff';
import { timeAgo, truncate } from '../../lib/format';
import { uid } from '../../lib/id';
import {
  draftToText,
  promptCommitToText,
  promptSnippet,
  promptVariables,
  renderPromptWithSamples,
  snapshotPromptToCommit,
} from '../../lib/prompts';
import { findMissingVariables } from '../../lib/template';
import { useQueryState } from '../../lib/useQueryState';

const ROLE_OPTIONS: PromptRole[] = ['system', 'user', 'assistant', 'tool', 'placeholder'];
const SNIPPET_KINDS = [
  { value: 'curl', label: 'cURL' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'sdk', label: 'Node (JSON)' },
] as const;
type SnippetKind = (typeof SNIPPET_KINDS)[number]['value'];

interface Draft {
  name: string;
  description: string;
  tagsText: string;
  type: PromptType;
  messages: PromptMessage[];
  template: string;
}

function toDraft(prompt: Prompt): Draft {
  return {
    name: prompt.name,
    description: prompt.description ?? '',
    tagsText: (prompt.tags ?? []).join(', '),
    type: prompt.type,
    messages: (prompt.messages ?? []).map((message) => ({ ...message })),
    template: prompt.template ?? '',
  };
}

function parseTags(text: string): string[] {
  return [...new Set(text.split(',').map((tag) => tag.trim()).filter(Boolean))];
}

function draftPrompt(prompt: Prompt, draft: Draft): Prompt {
  const tags = parseTags(draft.tagsText);
  const base = {
    type: draft.type,
    messages: draft.messages,
    template: draft.template,
  };
  return {
    ...prompt,
    name: draft.name.trim() || 'Untitled prompt',
    description: draft.description.trim(),
    tags,
    type: draft.type,
    messages: draft.messages.map((message) => ({ ...message })),
    template: draft.template,
    variables: promptVariables(base),
    updatedAt: Date.now(),
  };
}

function typeTone(type: PromptType): 'accent' | 'info' {
  return type === 'chat' ? 'accent' : 'info';
}

function PromptListItem({
  prompt,
  active,
  onSelect,
}: {
  prompt: Prompt;
  active: boolean;
  onSelect: () => void;
}) {
  const isProd = Boolean(prompt.productionCommitId);
  const isStaging = Boolean(prompt.stagingCommitId);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'block w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        active ? 'border-accent/50 bg-accent-soft/70' : 'border-line bg-surface hover:bg-surface-2',
      )}
    >
      <span className="flex items-center gap-2">
        <span className="truncate font-mono text-[12.5px] font-medium text-fg">{prompt.name}</span>
        <Badge tone={typeTone(prompt.type)} className="ml-auto shrink-0">
          {prompt.type}
        </Badge>
      </span>
      {prompt.description && <span className="mt-1 block truncate text-[11.5px] text-fg-3">{prompt.description}</span>}
      <span className="mt-2 flex flex-wrap items-center gap-1.5">
        {isProd && (
          <Badge tone="ok" dot>
            production
          </Badge>
        )}
        {isStaging && (
          <Badge tone="warn" dot>
            staging
          </Badge>
        )}
        <span className="ml-auto text-[10.5px] text-fg-3">
          {prompt.variables.length} var{prompt.variables.length === 1 ? '' : 's'} · {timeAgo(prompt.updatedAt / 1000)}
        </span>
      </span>
    </button>
  );
}

function DiffPane({
  title,
  side,
  lines,
}: {
  title: string;
  side: 'left' | 'right';
  lines: DiffLine[];
}) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface-2">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-fg-3">{title}</span>
      </div>
      <div className="max-h-[420px] overflow-auto py-1 font-mono text-[11.5px] leading-relaxed" role="region" aria-label={title}>
        {lines.length === 0 && <p className="px-3 py-2 text-fg-3">(empty)</p>}
        {lines.map((line, index) => {
          const highlight =
            (side === 'left' && line.type === 'remove') || (side === 'right' && line.type === 'add');
          return (
            <div
              key={index}
              className={cn(
                'whitespace-pre-wrap break-words px-3 py-0.5',
                highlight && side === 'left' && 'bg-bad-soft text-bad',
                highlight && side === 'right' && 'bg-ok-soft text-ok',
                !highlight && 'text-fg-2',
              )}
            >
              <span className="mr-1.5 inline-block w-3 select-none opacity-60">
                {side === 'left' ? (line.type === 'remove' ? '−' : ' ') : line.type === 'add' ? '+' : ' '}
              </span>
              {line.text || ' '}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PromptDetail({
  prompt,
  commits,
  onDelete,
  onOpenPlayground,
}: {
  prompt: Prompt;
  commits: PromptCommit[];
  onDelete: () => void;
  onOpenPlayground: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(prompt));
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState('editor');
  const [saving, setSaving] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [promoteProd, setPromoteProd] = useState(false);
  const [promoteStage, setPromoteStage] = useState(false);
  const [selectedCommitId, setSelectedCommitId] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<PromptCommit | null>(null);
  const [snippetKind, setSnippetKind] = useState<SnippetKind>('curl');

  useEffect(() => {
    setDraft(toDraft(prompt));
    setDirty(false);
    // Reset the draft when the stored prompt version changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt.id, prompt.updatedAt]);

  const sortedCommits = useMemo(() => [...commits].sort((a, b) => b.version - a.version), [commits]);
  const selectedCommit = sortedCommits.find((commit) => commit.id === selectedCommitId) ?? sortedCommits[0];
  const nextVersion = Math.max(0, ...commits.map((commit) => commit.version)) + 1;

  const promptLike = { type: draft.type, messages: draft.messages, template: draft.template };
  const variables = useMemo(() => promptVariables(promptLike), [draft.type, draft.messages, draft.template]);
  const preview = useMemo(() => renderPromptWithSamples(promptLike), [draft.type, draft.messages, draft.template]);
  const missing = useMemo(() => findMissingVariables(draftToText(promptLike), preview.values), [draft.type, draft.messages, draft.template, preview.values]);

  const diff = useMemo(() => {
    const source = selectedCommit ? promptCommitToText(selectedCommit) : '';
    const target = draftToText(promptLike);
    return {
      lines: diffLines(source, target),
      summary: diffSummary(source, target),
      identical: source === target,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCommit, draft.type, draft.messages, draft.template]);

  const leftLines = useMemo(() => diff.lines.filter((line) => line.type !== 'add'), [diff.lines]);
  const rightLines = useMemo(() => diff.lines.filter((line) => line.type !== 'remove'), [diff.lines]);

  const updateDraft = (patch: Partial<Draft>) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const updateMessage = (index: number, patch: Partial<PromptMessage>) => {
    setDirty(true);
    setDraft((prev) => ({
      ...prev,
      messages: prev.messages.map((message, i) => (i === index ? { ...message, ...patch } : message)),
    }));
  };

  const moveMessage = (index: number, direction: -1 | 1) => {
    setDirty(true);
    setDraft((prev) => {
      const next = [...prev.messages];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, messages: next };
    });
  };

  const removeMessage = (index: number) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, messages: prev.messages.filter((_, i) => i !== index) }));
  };

  const addMessage = () => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, messages: [...prev.messages, { role: 'user', content: '' }] }));
  };

  const saveChanges = async () => {
    setSaving(true);
    try {
      const next = draftPrompt(prompt, draft);
      await promptsRepo.put(next);
      setDirty(false);
      toast('Prompt saved', {
        description: 'Commit a version to keep this snapshot in history.',
        tone: 'success',
      });
    } catch (err) {
      toast('Could not save prompt', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const openCommitDialog = () => {
    setCommitMessage('');
    setPromoteProd(!prompt.productionCommitId);
    setPromoteStage(false);
    setCommitOpen(true);
  };

  const commitVersion = async () => {
    setSaving(true);
    try {
      const now = Date.now();
      const current = draftPrompt(prompt, draft);
      current.updatedAt = now;
      const snapshot = snapshotPromptToCommit(current, commitMessage, nextVersion);
      snapshot.promptId = prompt.id;
      snapshot.createdAt = now;
      await promptCommitsRepo.put(snapshot);
      const updated: Prompt = {
        ...current,
        ...(promoteProd ? { productionCommitId: snapshot.id } : {}),
        ...(promoteStage ? { stagingCommitId: snapshot.id } : {}),
      };
      await promptsRepo.put(updated);
      setCommitOpen(false);
      setDirty(false);
      setSelectedCommitId(snapshot.id);
      toast(`Committed v${snapshot.version}`, { tone: 'success' });
    } catch (err) {
      toast('Could not commit version', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const promoteCommit = async (commit: PromptCommit, env: 'production' | 'staging') => {
    try {
      const field = env === 'production' ? 'productionCommitId' : 'stagingCommitId';
      await promptsRepo.put({ ...prompt, [field]: commit.id });
      toast(`v${commit.version} promoted to ${env}`, { tone: 'success' });
    } catch (err) {
      toast('Could not promote version', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const restoreCommit = async () => {
    if (!restoreTarget) return;
    setSaving(true);
    try {
      const now = Date.now();
      const target = restoreTarget;
      const version = nextVersion;
      const messages = target.messages.map((message) => ({ ...message }));
      const snapshot: PromptCommit = {
        ...target,
        id: uid('pc'),
        promptId: prompt.id,
        version,
        message: `Restore v${target.version}`,
        createdAt: now,
        author: 'studio',
      };
      const restored: Prompt = {
        ...prompt,
        type: target.type,
        messages,
        template: target.template,
        tags: [...target.tags],
        variables: promptVariables({ type: target.type, messages, template: target.template }),
        updatedAt: now,
      };
      if (prompt.productionCommitId === target.id) restored.productionCommitId = snapshot.id;
      if (prompt.stagingCommitId === target.id) restored.stagingCommitId = snapshot.id;
      await promptCommitsRepo.put(snapshot);
      await promptsRepo.put(restored);
      setDraft(toDraft(restored));
      setDirty(false);
      setSelectedCommitId(snapshot.id);
      setRestoreTarget(null);
      toast(`Restored v${target.version} as v${version}`, { tone: 'success' });
    } catch (err) {
      toast('Could not restore version', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const snippet = useMemo(() => promptSnippet(promptLike, snippetKind), [draft.type, draft.messages, draft.template, snippetKind]);
  const isProd = Boolean(prompt.productionCommitId);
  const isStaging = Boolean(prompt.stagingCommitId);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-mono text-[16px] font-semibold text-fg">{prompt.name}</h2>
            <Badge tone={typeTone(prompt.type)}>{prompt.type}</Badge>
            {isProd && (
              <Badge tone="ok" dot>
                production
              </Badge>
            )}
            {isStaging && (
              <Badge tone="warn" dot>
                staging
              </Badge>
            )}
          </div>
          {prompt.description && <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-3">{prompt.description}</p>}
          {(prompt.tags ?? []).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {prompt.tags.map((tag) => (
                <Badge key={tag} tone="outline">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={onOpenPlayground}>
            <ExternalLink className="h-3.5 w-3.5" /> Open in Playground
          </Button>
          <Button variant="primary" size="sm" onClick={openCommitDialog}>
            <GitCommit className="h-3.5 w-3.5" /> Commit version
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Delete prompt ${prompt.name}`} title="Delete prompt" onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line">
          <TabsList className="border-b-0">
            <TabsTrigger value="editor">Editor</TabsTrigger>
            <TabsTrigger value="history">
              <History className="h-3.5 w-3.5" /> History &amp; diffs
            </TabsTrigger>
            <TabsTrigger value="code">
              <Code className="h-3.5 w-3.5" /> Code
            </TabsTrigger>
          </TabsList>
          <span className={cn('px-2 pb-1 text-[11px]', dirty ? 'text-warn' : 'text-fg-3')}>
            {dirty ? 'Unsaved changes' : 'All changes saved'}
          </span>
        </div>

        <TabsContent value="editor" className="mt-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <div className="min-w-0 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name" htmlFor="prompt-name">
                  <Input id="prompt-name" value={draft.name} onChange={(event) => updateDraft({ name: event.target.value })} placeholder="support-reply" />
                </Field>
                <Field label="Type" htmlFor="prompt-type">
                  <Select
                    id="prompt-type"
                    value={draft.type}
                    onChange={(event) => updateDraft({ type: event.target.value as PromptType })}
                    className="w-full"
                  >
                    <option value="chat">Chat (messages)</option>
                    <option value="completion">Completion (single template)</option>
                  </Select>
                </Field>
                <Field label="Description" htmlFor="prompt-description" className="sm:col-span-2">
                  <Input
                    id="prompt-description"
                    value={draft.description}
                    onChange={(event) => updateDraft({ description: event.target.value })}
                    placeholder="What this prompt is for"
                  />
                </Field>
                <Field label="Tags" htmlFor="prompt-tags" hint="Comma separated. Tags help you filter the prompt list." className="sm:col-span-2">
                  <Input
                    id="prompt-tags"
                    value={draft.tagsText}
                    onChange={(event) => updateDraft({ tagsText: event.target.value })}
                    placeholder="support, customer-facing"
                  />
                </Field>
              </div>

              {draft.type === 'chat' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-semibold text-fg">Messages</h3>
                      <p className="text-[11px] text-fg-3">Use {'{variable}'} placeholders. Placeholder messages are skipped when rendered.</p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={addMessage}>
                      <Plus className="h-3.5 w-3.5" /> Add message
                    </Button>
                  </div>
                  {draft.messages.length === 0 && (
                    <EmptyState compact title="No messages yet" description="Add a system or user message to start the chat template." />
                  )}
                  {draft.messages.map((message, index) => (
                    <div key={index} className="rounded-lg border border-line bg-surface-2/50 p-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          aria-label={`Message ${index + 1} role`}
                          value={message.role}
                          onChange={(event) => updateMessage(index, { role: event.target.value as PromptRole })}
                          className="w-[128px]"
                        >
                          {ROLE_OPTIONS.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </Select>
                        <span className="text-[11px] text-fg-3">Message {index + 1}</span>
                        <span className="flex-1" />
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="Move message up"
                          title="Move up"
                          disabled={index === 0}
                          onClick={() => moveMessage(index, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="Move message down"
                          title="Move down"
                          disabled={index === draft.messages.length - 1}
                          onClick={() => moveMessage(index, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove message ${index + 1}`}
                          title="Remove message"
                          onClick={() => removeMessage(index)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <CodeEditor
                        value={message.content}
                        onChange={(value) => updateMessage(index, { content: value })}
                        language="markdown"
                        height="104px"
                        className="mt-2 bg-surface"
                        ariaLabel={`Message ${index + 1} content`}
                        placeholder="Write the message content…"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <Field label="Template" htmlFor="prompt-template" hint="Use {variable} or {{variable}} placeholders.">
                  <CodeEditor
                    value={draft.template}
                    onChange={(value) => updateDraft({ template: value })}
                    language="markdown"
                    height="220px"
                    placeholder="Write a response to: {input}"
                    ariaLabel="Completion prompt template"
                  />
                </Field>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <span className="text-[11px] text-fg-3">Saving keeps your edits. Committing adds them to version history.</span>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" onClick={() => { setDraft(toDraft(prompt)); setDirty(false); }} disabled={!dirty || saving}>
                    Discard edits
                  </Button>
                  <Button variant="primary" onClick={saveChanges} disabled={!dirty || saving}>
                    <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save changes'}
                  </Button>
                </div>
              </div>
            </div>

            <div className="min-w-0 space-y-4">
              <Card className="min-w-0 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-fg">Preview with sample values</h3>
                  <Badge tone="accent">{variables.length} variable{variables.length === 1 ? '' : 's'}</Badge>
                </div>
                {variables.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {variables.map((name) => (
                      <span key={name} className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-fg-2">
                        {`{${name}}`}
                        {missing.includes(name) ? (
                          <span className="text-bad">missing</span>
                        ) : (
                          <span className="max-w-[140px] truncate text-fg-3">= {truncate(String(preview.values[name] ?? ''), 26)}</span>
                        )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-[11.5px] text-fg-3">No template variables detected in this prompt.</p>
                )}
                <div className="mt-3 space-y-2">
                  {preview.messages.length === 0 && <p className="text-xs text-fg-3">Add a message to preview the rendered prompt.</p>}
                  {preview.messages.map((message, index) => (
                    <div
                      key={index}
                      className={cn(
                        'rounded-xl border px-3 py-2',
                        message.role === 'system'
                          ? 'border-line bg-surface-2'
                          : message.role === 'assistant'
                            ? 'border-line bg-surface-2/60'
                            : 'border-accent/25 bg-accent-soft/60',
                      )}
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">{message.role}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-fg-2">
                        {message.content || <span className="text-fg-3">(empty)</span>}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-fg-3">
                  Preview uses sample values for known variables. Placeholders stay as-is when no value is available.
                </p>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          {sortedCommits.length === 0 ? (
            <EmptyState
              icon={<GitCommit className="h-4 w-4" />}
              title="No committed versions yet"
              description="Commit the current draft to create the first entry in history. You can compare, restore, and promote committed versions."
              action={
                <Button variant="primary" onClick={openCommitDialog}>
                  <GitCommit className="h-3.5 w-3.5" /> Commit version
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-[12.5px] font-semibold text-fg">Version history</h3>
                  <span className="text-[11px] text-fg-3">{sortedCommits.length} commit{sortedCommits.length === 1 ? '' : 's'}</span>
                </div>
                <div className="max-h-[460px] space-y-1.5 overflow-y-auto pr-1">
                  {sortedCommits.map((commit) => {
                    const active = selectedCommit?.id === commit.id;
                    const commitProd = prompt.productionCommitId === commit.id;
                    const commitStage = prompt.stagingCommitId === commit.id;
                    return (
                      <div
                        key={commit.id}
                        className={cn(
                          'rounded-lg border p-2.5 transition-colors',
                          active ? 'border-accent/50 bg-accent-soft/60' : 'border-line bg-surface hover:bg-surface-2',
                        )}
                      >
                        <button type="button" onClick={() => setSelectedCommitId(commit.id)} className="block w-full text-left focus-visible:outline-none">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="accent">v{commit.version}</Badge>
                            {commitProd && (
                              <Badge tone="ok" dot>
                                production
                              </Badge>
                            )}
                            {commitStage && (
                              <Badge tone="warn" dot>
                                staging
                              </Badge>
                            )}
                          </span>
                          <span className="mt-1 block truncate text-xs font-medium text-fg">{commit.message}</span>
                          <span className="mt-0.5 block text-[11px] text-fg-3">
                            {commit.author} · {timeAgo(commit.createdAt / 1000)}
                          </span>
                        </button>
                        {(!commitProd || !commitStage) && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {!commitStage && (
                              <Button size="xs" variant="ghost" onClick={() => void promoteCommit(commit, 'staging')}>
                                Stage
                              </Button>
                            )}
                            {!commitProd && (
                              <Button size="xs" variant="ghost" onClick={() => void promoteCommit(commit, 'production')}>
                                Promote
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[12.5px] font-semibold text-fg">
                      {selectedCommit ? `v${selectedCommit.version} → current draft` : 'Current draft'}
                    </h3>
                    <p className="text-[11px] text-fg-3">
                      {diff.identical
                        ? 'The draft matches this committed version.'
                        : `Line diff: ${diff.summary}${dirty ? ' · draft has unsaved edits' : ''}`}
                    </p>
                  </div>
                  {selectedCommit && (
                    <Button variant="secondary" size="sm" onClick={() => setRestoreTarget(selectedCommit)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Restore v{selectedCommit.version}
                    </Button>
                  )}
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <DiffPane title={selectedCommit ? `Committed v${selectedCommit.version}` : 'No committed version'} side="left" lines={leftLines} />
                  <DiffPane title="Current draft" side="right" lines={rightLines} />
                </div>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="code" className="mt-4">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-fg">Call this prompt through ish-server</h3>
                <p className="text-[11px] text-fg-3">Snippets render the prompt with sample values. Replace them before you run the code.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented options={SNIPPET_KINDS.map((kind) => ({ value: kind.value, label: kind.label }))} value={snippetKind} onChange={setSnippetKind} ariaLabel="Snippet language" />
                <CopyButton text={snippet} label="Copy snippet" variant="secondary" />
              </div>
            </div>
            <CodeEditor value={snippet} language="text" readOnly height="340px" ariaLabel="Prompt code snippet" />
            <p className="text-[11px] leading-relaxed text-fg-3">
              Set <code className="font-mono text-fg-2">ISH_SERVER_URL</code> and <code className="font-mono text-fg-2">ISH_API_KEY</code> in your environment. Change{' '}
              <code className="font-mono text-fg-2">provider</code> and <code className="font-mono text-fg-2">model</code> to use a hosted model instead of the local mock.
            </p>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={commitOpen} onOpenChange={setCommitOpen}>
        <DialogContent
          title="Commit version"
          description={`Save a snapshot of ${prompt.name} as v${nextVersion}.`}
          size="sm"
          footer={
            <>
              <Button variant="secondary" onClick={() => setCommitOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void commitVersion()} disabled={saving}>
                {saving ? 'Committing…' : `Commit v${nextVersion}`}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="Commit message" htmlFor="prompt-commit-message" hint="Describe what changed in this version.">
              <Input
                id="prompt-commit-message"
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                placeholder="e.g. Require a concrete next step"
              />
            </Field>
            <div className="space-y-2.5 rounded-lg border border-line bg-surface-2/60 p-3">
              <label className="flex items-center justify-between gap-3 text-xs text-fg-2">
                <span>Promote to production</span>
                <Switch checked={promoteProd} onCheckedChange={setPromoteProd} aria-label="Promote to production" />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-fg-2">
                <span>Promote to staging</span>
                <Switch checked={promoteStage} onCheckedChange={setPromoteStage} aria-label="Promote to staging" />
              </label>
            </div>
            {dirty && <p className="text-[11px] text-fg-3">Unsaved edits to the prompt are included in this commit.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open) setRestoreTarget(null);
        }}
        title={restoreTarget ? `Restore v${restoreTarget.version}?` : 'Restore version'}
        description={
          restoreTarget
            ? `The current draft will be replaced with v${restoreTarget.version} and saved as a new commit (v${nextVersion}). Earlier versions stay in history.`
            : undefined
        }
        confirmLabel={restoreTarget ? `Restore as v${nextVersion}` : 'Restore'}
        tone="primary"
        busy={saving}
        onConfirm={() => void restoreCommit()}
      />
    </div>
  );
}

interface NewPromptState {
  name: string;
  description: string;
  type: PromptType;
  tags: string;
  starter: string;
}

const EMPTY_NEW_PROMPT: NewPromptState = {
  name: '',
  description: '',
  type: 'chat',
  tags: '',
  starter: '',
};

export function PromptsPage() {
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useQueryState<string>('prompt', '');
  const { items: prompts, loading } = useRepoList(promptsRepo);
  const { items: commits } = useRepoList(promptCommitsRepo);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newPrompt, setNewPrompt] = useState<NewPromptState>(EMPTY_NEW_PROMPT);
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Prompt | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const allTags = useMemo(() => [...new Set(prompts.flatMap((prompt) => prompt.tags ?? []))].sort(), [prompts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...prompts]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((prompt) => {
        if (tagFilter && !(prompt.tags ?? []).includes(tagFilter)) return false;
        if (!q) return true;
        return `${prompt.name} ${prompt.description} ${(prompt.tags ?? []).join(' ')}`.toLowerCase().includes(q);
      });
  }, [prompts, search, tagFilter]);

  const active = prompts.find((prompt) => prompt.id === selectedId) ?? filtered[0];

  const openPlayground = (prompt: Prompt) => {
    navigate({ to: '/playground', search: { prompt: prompt.id } } as never);
  };

  const loadStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterData();
      toast('Starter content loaded', { tone: 'success' });
    } catch (err) {
      toast('Could not load starter content', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSeeding(false);
    }
  };

  const openNewDialog = () => {
    setNewPrompt(EMPTY_NEW_PROMPT);
    setNewOpen(true);
  };

  const createPrompt = async () => {
    const name = newPrompt.name.trim();
    if (!name) {
      toast('Enter a prompt name', { tone: 'error' });
      return;
    }
    setCreating(true);
    try {
      const now = Date.now();
      const type = newPrompt.type;
      const messages: PromptMessage[] =
        type === 'chat'
          ? [
              ...(newPrompt.starter.trim() ? [{ role: 'system' as const, content: newPrompt.starter.trim() }] : []),
              { role: 'user' as const, content: '{input}' },
            ]
          : [];
      const template = type === 'completion' ? newPrompt.starter.trim() || 'Write a response to: {input}' : '';
      const base = { type, messages, template };
      const prompt: Prompt = {
        id: uid('prompt'),
        name,
        description: newPrompt.description.trim(),
        type,
        messages,
        template,
        variables: promptVariables(base),
        tags: parseTags(newPrompt.tags),
        productionCommitId: null,
        stagingCommitId: null,
        createdAt: now,
        updatedAt: now,
      };
      const initialCommit = snapshotPromptToCommit(prompt, 'Initial version', 1);
      initialCommit.promptId = prompt.id;
      initialCommit.createdAt = now;
      await promptsRepo.put(prompt);
      await promptCommitsRepo.put(initialCommit);
      setNewOpen(false);
      setSelectedId(prompt.id);
      setSearch('');
      setTagFilter('');
      toast('Prompt created', { description: 'Edit the draft, then commit a version when ready.', tone: 'success' });
    } catch (err) {
      toast('Could not create prompt', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setCreating(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const related = commits.filter((commit) => commit.promptId === deleteTarget.id).map((commit) => commit.id);
      await promptsRepo.remove(deleteTarget.id);
      if (related.length) await promptCommitsRepo.bulkRemove(related);
      if (active?.id === deleteTarget.id) setSelectedId('');
      setDeleteTarget(null);
      toast('Prompt deleted');
    } catch (err) {
      toast('Could not delete prompt', { description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="min-w-0">
      <PageHeader
        title="Prompts"
        description="Author chat and completion templates, commit versions, compare diffs, and promote releases to staging or production."
        actions={
          <Button variant="primary" onClick={openNewDialog}>
            <Plus className="h-4 w-4" /> New prompt
          </Button>
        }
      />

      {loading ? (
        <div className="py-16">
          <div className="flex justify-center">
            <Spinner label="Loading prompts…" />
          </div>
        </div>
      ) : prompts.length === 0 ? (
        <EmptyState
          icon={<Braces className="h-4 w-4" />}
          title="No prompts yet"
          description="Create a chat or completion template, or load the starter prompts to explore versioning, diffs, and environment promotion."
          action={
            <>
              <Button variant="primary" onClick={openNewDialog}>
                <Plus className="h-4 w-4" /> New prompt
              </Button>
              <Button variant="secondary" onClick={() => void loadStarter()} disabled={seeding}>
                {seeding ? 'Loading…' : 'Load starter content'}
              </Button>
            </>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="min-w-0 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search prompts" aria-label="Search prompts" className="pl-8" />
            </div>
            <Select value={tagFilter} onChange={(event) => setTagFilter(event.target.value)} aria-label="Filter by tag" className="w-full">
              <option value="">All tags</option>
              {allTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </Select>
            <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-1 lg:max-h-[calc(100vh-280px)]">
              {filtered.map((prompt) => (
                <PromptListItem key={prompt.id} prompt={prompt} active={active?.id === prompt.id} onSelect={() => setSelectedId(prompt.id)} />
              ))}
              {filtered.length === 0 && (
                <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-fg-3">No prompts match this filter.</p>
              )}
            </div>
          </aside>

          <section className="min-w-0">
            {active ? (
              <Card className="min-w-0 p-4">
                <PromptDetail
                  key={active.id}
                  prompt={active}
                  commits={commits.filter((commit) => commit.promptId === active.id)}
                  onOpenPlayground={() => openPlayground(active)}
                  onDelete={() => setDeleteTarget(active)}
                />
              </Card>
            ) : (
              <EmptyState compact icon={<Braces className="h-4 w-4" />} title="Select a prompt" description="Choose a prompt on the left to edit it, review its history, or copy a snippet." />
            )}
          </section>
        </div>
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent
          title="New prompt"
          description="Start a chat or completion template. You can edit everything after creating it."
          size="md"
          footer={
            <>
              <Button variant="secondary" onClick={() => setNewOpen(false)} disabled={creating}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void createPrompt()} disabled={creating || !newPrompt.name.trim()}>
                {creating ? 'Creating…' : 'Create prompt'}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="new-prompt-name" required>
                <Input
                  id="new-prompt-name"
                  autoFocus
                  value={newPrompt.name}
                  onChange={(event) => setNewPrompt((prev) => ({ ...prev, name: event.target.value }))}
                  placeholder="support-reply"
                />
              </Field>
              <Field label="Type" htmlFor="new-prompt-type">
                <Select
                  id="new-prompt-type"
                  value={newPrompt.type}
                  onChange={(event) => setNewPrompt((prev) => ({ ...prev, type: event.target.value as PromptType }))}
                  className="w-full"
                >
                  <option value="chat">Chat (messages)</option>
                  <option value="completion">Completion (single template)</option>
                </Select>
              </Field>
            </div>
            <Field label="Description" htmlFor="new-prompt-description">
              <Input
                id="new-prompt-description"
                value={newPrompt.description}
                onChange={(event) => setNewPrompt((prev) => ({ ...prev, description: event.target.value }))}
                placeholder="What this prompt is for"
              />
            </Field>
            <Field label="Tags" htmlFor="new-prompt-tags" hint="Comma separated, optional.">
              <Input
                id="new-prompt-tags"
                value={newPrompt.tags}
                onChange={(event) => setNewPrompt((prev) => ({ ...prev, tags: event.target.value }))}
                placeholder="support, customer-facing"
              />
            </Field>
            <Field
              label={newPrompt.type === 'chat' ? 'System prompt' : 'Template'}
              htmlFor="new-prompt-starter"
              hint={
                newPrompt.type === 'chat'
                  ? 'Optional. A user message with {input} is added automatically.'
                  : 'Use {variable} placeholders, for example {input}.'
              }
            >
              <Textarea
                id="new-prompt-starter"
                rows={4}
                value={newPrompt.starter}
                onChange={(event) => setNewPrompt((prev) => ({ ...prev, starter: event.target.value }))}
                placeholder={newPrompt.type === 'chat' ? 'You are a helpful assistant…' : 'Write a response to: {input}'}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete ${deleteTarget.name}?` : 'Delete prompt'}
        description="The prompt and its committed versions are removed from this browser. This cannot be undone."
        confirmLabel="Delete prompt"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
