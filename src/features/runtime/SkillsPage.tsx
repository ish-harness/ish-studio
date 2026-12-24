import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  GitCompare,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { Skill, SkillRevision } from '../../api/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CodeEditor } from '../../components/ui/CodeEditor';
import { ConfirmDialog, Dialog, DialogContent } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { diffLines, diffStats, type DiffLine } from '../../lib/diff';
import { formatDateTime, timeAgo, truncate } from '../../lib/format';
import { useQueryState } from '../../lib/useQueryState';
import { InlineError, LoadingBlock, QueryError, errorMessage, shortHash } from './shared';

interface DiffRow {
  left?: { text: string; type: 'same' | 'remove' };
  right?: { text: string; type: 'same' | 'add' };
}

function buildSideBySide(a: string, b: string): DiffRow[] {
  const rows: DiffRow[] = [];
  for (const line of diffLines(a, b)) {
    if (line.type === 'same') {
      rows.push({ left: { text: line.text, type: 'same' }, right: { text: line.text, type: 'same' } });
    } else if (line.type === 'remove') {
      rows.push({ left: { text: line.text, type: 'remove' } });
    } else {
      rows.push({ right: { text: line.text, type: 'add' } });
    }
  }
  return rows;
}

function DiffPanel({
  currentPrompt,
  revision,
}: {
  currentPrompt: string;
  revision: SkillRevision;
}) {
  const revisionPrompt = revision.prompt ?? '';
  const lines: DiffLine[] = useMemo(() => diffLines(currentPrompt, revisionPrompt), [currentPrompt, revisionPrompt]);
  const rows = useMemo(() => buildSideBySide(currentPrompt, revisionPrompt), [currentPrompt, revisionPrompt]);
  const stats = useMemo(() => diffStats(lines), [lines]);
  const versionLabel = `v${revision.version ?? shortHash(revision.revision_id, 8, 0)}`;

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/70 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <GitCompare className="h-4 w-4 text-fg-3" />
          <h3 className="text-[12.5px] font-semibold text-fg">Prompt diff</h3>
          <Badge tone="ok">+{stats.added} lines in {versionLabel}</Badge>
          <Badge tone="bad">−{stats.removed} lines in current</Badge>
        </div>
        <span className="text-[11px] text-fg-3">
          {revision.created_at ? `Version from ${formatDateTime(revision.created_at)}` : 'Select a revision'}
        </span>
      </div>

      {stats.added === 0 && stats.removed === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-fg-3">The current prompt is identical to this revision.</p>
      ) : (
        <>
          {/* Desktop: side-by-side aligned rows */}
          <div className="hidden md:block">
            <div className="grid grid-cols-2 border-b border-line bg-surface-2/40 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-3">
              <div className="border-r border-line px-3 py-2">Current prompt</div>
              <div className="px-3 py-2">Revision {versionLabel}</div>
            </div>
            <div className="max-h-[420px] overflow-y-auto">
              {rows.map((row, index) => (
                <div key={index} className="grid grid-cols-2 border-b border-line/60 last:border-b-0">
                  <div
                    className={cn(
                      'whitespace-pre-wrap break-words border-r border-line px-3 py-0.5 font-mono text-[11.5px] leading-relaxed',
                      row.left?.type === 'remove' ? 'bg-bad-soft text-bad' : 'text-fg-2',
                    )}
                  >
                    {row.left ? `${row.left.type === 'remove' ? '− ' : '  '}${row.left.text || ' '}` : ' '}
                  </div>
                  <div
                    className={cn(
                      'whitespace-pre-wrap break-words px-3 py-0.5 font-mono text-[11.5px] leading-relaxed',
                      row.right?.type === 'add' ? 'bg-ok-soft text-ok' : 'text-fg-2',
                    )}
                  >
                    {row.right ? `${row.right.type === 'add' ? '+ ' : '  '}${row.right.text || ' '}` : ' '}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Mobile: unified diff */}
          <div className="max-h-[420px] overflow-y-auto md:hidden">
            {lines.map((line, index) => (
              <div
                key={index}
                className={cn(
                  'whitespace-pre-wrap break-words border-b border-line/60 px-3 py-0.5 font-mono text-[11.5px] leading-relaxed last:border-b-0',
                  line.type === 'remove' ? 'bg-bad-soft text-bad' : line.type === 'add' ? 'bg-ok-soft text-ok' : 'text-fg-2',
                )}
              >
                {line.type === 'remove' ? '− ' : line.type === 'add' ? '+ ' : '  '}
                {line.text || ' '}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function RevisionList({
  revisions,
  selectedId,
  onSelect,
  loading,
  error,
  onRetry,
}: {
  revisions: SkillRevision[];
  selectedId: string;
  onSelect: (revision: SkillRevision) => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  if (error) return <QueryError message={`Could not load revisions: ${error}`} onRetry={onRetry} />;
  if (loading) return <LoadingBlock label="Loading revisions…" />;
  if (revisions.length === 0) {
    return (
      <EmptyState
        compact
        title="No revisions yet"
        description="Revision history is recorded after you save changes to this skill."
      />
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {revisions.map((revision, index) => {
        const active = revision.revision_id === selectedId;
        const version = revision.version ?? revisions.length - index;
        return (
          <button
            key={revision.revision_id}
            type="button"
            onClick={() => onSelect(revision)}
            aria-pressed={active}
            className={cn(
              'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              active ? 'border-accent/40 bg-accent-soft/60' : 'border-line bg-surface hover:bg-surface-2',
            )}
          >
            <span
              className={cn(
                'mt-0.5 flex h-7 min-w-[2rem] shrink-0 items-center justify-center rounded-lg px-1.5 text-[11px] font-semibold',
                active ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg-2',
              )}
            >
              v{version}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-fg">Revision {version}</span>
                <span className="text-[10.5px] text-fg-3">{timeAgo(revision.created_at)}</span>
              </span>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] text-fg-3">
                {shortHash(revision.revision_id, 12, 0)}
              </span>
              {revision.name && revision.name !== '' && (
                <span className="mt-0.5 block truncate text-[11px] text-fg-3">{truncate(revision.name, 48)}</span>
              )}
              {active && <span className="mt-1 block text-[10.5px] text-accent">Comparing against the current prompt</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function SkillsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [skillParam, setSkillParam] = useQueryState<string>('skill', '');
  const [search, setSearch] = useState('');

  const listQuery = useQuery({ queryKey: ['skills'], queryFn: api.skills.list });
  const skills = useMemo(() => listQuery.data ?? [], [listQuery.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((skill) =>
      `${skill.id} ${skill.name} ${skill.description ?? ''}`.toLowerCase().includes(q),
    );
  }, [skills, search]);

  const activeSkill: Skill | undefined = skills.find((skill) => skill.id === skillParam) ?? skills[0];
  const activeId = activeSkill?.id ?? '';

  useEffect(() => {
    if (skillParam && !skills.some((skill) => skill.id === skillParam) && skills.length > 0) {
      setSkillParam('');
    }
  }, [skillParam, skills, setSkillParam]);

  const revisionsQuery = useQuery({
    queryKey: ['skill-revisions', activeId],
    queryFn: () => api.skills.revisions(activeId),
    enabled: Boolean(activeId),
  });
  const revisions = useMemo(
    () =>
      [...(revisionsQuery.data ?? [])].sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0)),
    [revisionsQuery.data],
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedRevisionId, setSelectedRevisionId] = useState('');

  useEffect(() => {
    if (!activeSkill) {
      setName('');
      setDescription('');
      setPrompt('');
    } else {
      setName(activeSkill.name ?? '');
      setDescription(activeSkill.description ?? '');
      setPrompt(activeSkill.prompt ?? '');
    }
    setSelectedRevisionId('');
    setFormError('');
    // Only reset the form when the selected skill or its saved version changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSkill?.id, activeSkill?.updated_at]);

  const dirty =
    Boolean(activeSkill) &&
    (name !== (activeSkill?.name ?? '') ||
      description !== (activeSkill?.description ?? '') ||
      prompt !== (activeSkill?.prompt ?? ''));

  const selectedRevision = revisions.find((revision) => revision.revision_id === selectedRevisionId);

  // Create dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // Delete / rollback state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<SkillRevision | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [actionError, setActionError] = useState('');

  const openCreate = () => {
    setNewId('');
    setNewName('');
    setNewDescription('');
    setNewPrompt('');
    setCreateError('');
    setCreateOpen(true);
  };

  const createSkill = async (event: FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const id = newId.trim();
    const skillName = newName.trim();
    if (!id || !skillName || !newPrompt.trim()) {
      setCreateError('Skill ID, name, and prompt instructions are required.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      await api.skills.create({ id, name: skillName, description: newDescription.trim(), prompt: newPrompt });
      toast('Skill created', { description: id, tone: 'success' });
      setCreateOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['skills'] });
      setSkillParam(id);
    } catch (error) {
      setCreateError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const saveSkill = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeSkill || saving) return;
    if (!name.trim() || !prompt.trim()) {
      setFormError('Name and prompt instructions are required.');
      return;
    }
    setSaving(true);
    setFormError('');
    setActionError('');
    try {
      await api.skills.update(activeSkill.id, {
        name: name.trim(),
        description: description.trim(),
        prompt,
      });
      toast('Skill saved', {
        description: 'The previous version was added to the revision history.',
        tone: 'success',
      });
      await queryClient.invalidateQueries({ queryKey: ['skills'] });
      await queryClient.invalidateQueries({ queryKey: ['skill-revisions', activeSkill.id] });
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const deleteSkill = async () => {
    if (!activeSkill || deleting) return;
    setDeleting(true);
    setActionError('');
    try {
      await api.skills.remove(activeSkill.id);
      toast('Skill deleted', { description: activeSkill.id, tone: 'success' });
      setDeleteOpen(false);
      setSkillParam('');
      await queryClient.invalidateQueries({ queryKey: ['skills'] });
    } catch (error) {
      setActionError(`Could not delete ${activeSkill.id}: ${errorMessage(error)}`);
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const rollback = async () => {
    if (!activeSkill || !rollbackTarget || rollingBack) return;
    setRollingBack(true);
    setActionError('');
    try {
      await api.skills.rollback(activeSkill.id, rollbackTarget.revision_id);
      toast('Revision restored', {
        description: `Rolled back to version ${rollbackTarget.version ?? ''}. A new revision was recorded.`,
        tone: 'success',
      });
      setRollbackTarget(null);
      setSelectedRevisionId('');
      await queryClient.invalidateQueries({ queryKey: ['skills'] });
      await queryClient.invalidateQueries({ queryKey: ['skill-revisions', activeSkill.id] });
      try {
        const fresh = await api.skills.get(activeSkill.id);
        setName(fresh.name ?? '');
        setDescription(fresh.description ?? '');
        setPrompt(fresh.prompt ?? '');
      } catch {
        // The list refresh above still updates the saved skill.
      }
    } catch (error) {
      setActionError(errorMessage(error));
      setRollbackTarget(null);
    } finally {
      setRollingBack(false);
    }
  };

  const playground = () => {
    if (!activeId) return;
    navigate({ to: '/playground', search: { skill: activeId } } as never);
  };

  return (
    <div>
      <PageHeader
        title="Skills"
        description="Versioned skill instructions for agents. Edit a skill, compare revisions, roll back, and open it directly in the Playground."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
              <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> New skill
            </Button>
          </>
        }
      />

      {actionError && (
        <div className="mb-4">
          <InlineError message={actionError} />
        </div>
      )}

      {listQuery.isError ? (
        <QueryError message={`Could not load skills: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading skills…" />
      ) : skills.length === 0 ? (
        <EmptyState
          icon={<Wand2 className="h-4.5 w-4.5" />}
          title="No skills yet"
          description="Skills are reusable instruction sets stored by ish-server. Create one to reuse it across Playground runs."
          action={
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Create skill
            </Button>
          }
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(240px,27%)_minmax(0,1fr)]">
          <Card className="p-3">
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-3" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search skills"
                aria-label="Search skills"
                className="pl-8"
              />
            </div>
            <p className="px-1 pb-1.5 text-[11px] text-fg-3">
              {filtered.length} of {skills.length} skills
            </p>
            <div className="flex max-h-[calc(100vh-300px)] min-h-[160px] flex-col gap-1 overflow-y-auto pr-0.5">
              {filtered.map((skill) => {
                const active = skill.id === activeId;
                return (
                  <button
                    key={skill.id}
                    type="button"
                    onClick={() => setSkillParam(skill.id)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      active ? 'border-accent/40 bg-accent-soft/60' : 'border-transparent hover:border-line hover:bg-surface-2',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                          active ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg-3',
                        )}
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-semibold text-fg">{skill.name || skill.id}</span>
                        <span className="block truncate font-mono text-[10.5px] text-fg-3">{skill.id}</span>
                      </span>
                    </span>
                    {skill.description && <span className="mt-1.5 block text-[11px] leading-snug text-fg-3">{truncate(skill.description, 90)}</span>}
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <p className="px-2 py-6 text-center text-xs text-fg-3">No skills match “{search}”.</p>
              )}
            </div>
          </Card>

          <div className="min-w-0">
            {!activeSkill ? (
              <EmptyState icon={<Wand2 className="h-4.5 w-4.5" />} title="Select a skill" description="Choose a skill on the left to edit it." />
            ) : (
              <div className="space-y-4">
                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
                    <div className="min-w-0">
                      <p className="eyebrow mb-1">Skill</p>
                      <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-fg">
                        {activeSkill.name || activeSkill.id}
                        <span className="font-mono text-[11.5px] font-normal text-fg-3">{activeSkill.id}</span>
                        {dirty && <Badge tone="warn">Unsaved changes</Badge>}
                      </h2>
                      <p className="mt-1 text-[11.5px] text-fg-3">
                        Updated {formatDateTime(activeSkill.updated_at ?? activeSkill.created_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="primary" size="sm" onClick={playground}>
                        <Send className="h-3.5 w-3.5" /> Open in Playground
                      </Button>
                      <Button variant="danger-ghost" size="sm" onClick={() => setDeleteOpen(true)}>
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>

                  <form onSubmit={saveSkill} className="space-y-3.5 p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Name" htmlFor="skill-name" required>
                        <Input
                          id="skill-name"
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          placeholder="Skill name"
                          disabled={saving}
                        />
                      </Field>
                      <Field label="Description" htmlFor="skill-description">
                        <Input
                          id="skill-description"
                          value={description}
                          onChange={(event) => setDescription(event.target.value)}
                          placeholder="What is this skill for?"
                          disabled={saving}
                        />
                      </Field>
                    </div>
                    <Field
                      label="Prompt instructions"
                      htmlFor="skill-prompt"
                      required
                      hint="Saving creates a new revision. The previous prompt is kept in history."
                    >
                      <div id="skill-prompt">
                        <CodeEditor
                          value={prompt}
                          onChange={setPrompt}
                          language="markdown"
                          height="280px"
                          readOnly={saving}
                          placeholder="Instructions the agent should follow…"
                          ariaLabel="Skill prompt instructions"
                        />
                      </div>
                    </Field>

                    {formError && <InlineError message={formError} />}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="submit" variant="primary" size="sm" disabled={saving || !dirty}>
                        <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save new revision'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving || !dirty}
                        onClick={() => {
                          setName(activeSkill.name ?? '');
                          setDescription(activeSkill.description ?? '');
                          setPrompt(activeSkill.prompt ?? '');
                          setFormError('');
                        }}
                      >
                        Discard changes
                      </Button>
                      {dirty && <span className="text-[11px] text-fg-3">You have edits that are not saved as a revision.</span>}
                    </div>
                  </form>
                </Card>

                <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(260px,34%)]">
                  <div className="min-w-0 space-y-3">
                    {selectedRevision ? (
                      <>
                        <DiffPanel currentPrompt={prompt} revision={selectedRevision} />
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-3">
                          <p className="text-xs leading-relaxed text-fg-2">
                            Rolling back restores <span className="font-semibold text-fg">version {selectedRevision.version ?? 'selected'}</span> as a
                            new revision. Current unsaved edits will be replaced.
                          </p>
                          <Button variant="secondary" size="sm" onClick={() => setRollbackTarget(selectedRevision)}>
                            <RotateCcw className="h-3.5 w-3.5" /> Roll back to this revision
                          </Button>
                        </div>
                      </>
                    ) : (
                      <Card className="flex items-start gap-3 p-4">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                          <GitCompare className="h-4 w-4" />
                        </span>
                        <div>
                          <h3 className="text-[13px] font-semibold text-fg">Compare a revision</h3>
                          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                            Pick a version from the revision history to see a line-by-line diff against the prompt in the editor.
                            Added lines in the revision are green; lines missing from the revision are red.
                          </p>
                        </div>
                      </Card>
                    )}
                  </div>

                  <Card className="min-w-0 p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
                        <Pencil className="h-3.5 w-3.5 text-fg-3" /> Revision history
                      </h3>
                      <Badge tone="neutral">{revisions.length}</Badge>
                    </div>
                    <div className="max-h-[440px] overflow-y-auto pr-0.5">
                      <RevisionList
                        revisions={revisions}
                        selectedId={selectedRevisionId}
                        onSelect={(revision) =>
                          setSelectedRevisionId((current) => (current === revision.revision_id ? '' : revision.revision_id))
                        }
                        loading={revisionsQuery.isPending}
                        error={revisionsQuery.isError ? errorMessage(revisionsQuery.error) : ''}
                        onRetry={() => void revisionsQuery.refetch()}
                      />
                    </div>
                  </Card>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create skill */}
      <Dialog open={createOpen} onOpenChange={(open) => !open && !creating && setCreateOpen(false)}>
        <DialogContent
          title="Create skill"
          description="Skills are stored by ish-server and can be attached to agent runs."
          size="md"
          footer={
            <>
              <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)} disabled={creating}>
                Cancel
              </Button>
              <Button type="submit" form="create-skill-form" variant="primary" size="sm" disabled={creating}>
                {creating ? 'Creating…' : 'Create skill'}
              </Button>
            </>
          }
        >
          <form id="create-skill-form" onSubmit={createSkill} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Skill ID" htmlFor="new-skill-id" required hint="Lowercase letters, digits, dashes.">
                <Input
                  id="new-skill-id"
                  value={newId}
                  onChange={(event) => setNewId(event.target.value)}
                  placeholder="e.g. refund-policy"
                  className="font-mono"
                  disabled={creating}
                />
              </Field>
              <Field label="Name" htmlFor="new-skill-name" required>
                <Input
                  id="new-skill-name"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  placeholder="Refund policy"
                  disabled={creating}
                />
              </Field>
            </div>
            <Field label="Description" htmlFor="new-skill-description">
              <Input
                id="new-skill-description"
                value={newDescription}
                onChange={(event) => setNewDescription(event.target.value)}
                placeholder="Optional summary"
                disabled={creating}
              />
            </Field>
            <Field label="Prompt instructions" htmlFor="new-skill-prompt" required>
              <Textarea
                id="new-skill-prompt"
                value={newPrompt}
                onChange={(event) => setNewPrompt(event.target.value)}
                rows={6}
                placeholder="Instructions the agent should follow…"
                disabled={creating}
              />
            </Field>
            {createError && <InlineError message={createError} />}
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => !open && !deleting && setDeleteOpen(false)}
        title={`Delete skill “${activeSkill?.name || activeSkill?.id || ''}”?`}
        description="The skill and its revision history will be removed from ish-server. Runs that reference it by ID will fail to resolve the skill."
        confirmLabel="Delete skill"
        busy={deleting}
        onConfirm={() => void deleteSkill()}
      />

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onOpenChange={(open) => !open && !rollingBack && setRollbackTarget(null)}
        title={`Roll back to version ${rollbackTarget?.version ?? ''}?`}
        description="The selected revision's prompt, name, and description replace the current skill as a new revision. Unsaved edits in the editor are discarded."
        confirmLabel="Roll back"
        tone="primary"
        busy={rollingBack}
        onConfirm={() => void rollback()}
      />
    </div>
  );
}
