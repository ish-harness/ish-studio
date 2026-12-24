import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { ApiKeyRecord } from '../../api/types';
import { toast } from '../../app/store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { CopyButton } from '../../components/ui/CopyButton';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field, Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { cn } from '../../lib/cn';
import { formatDateTime, timeAgo } from '../../lib/format';
import { InlineError, LoadingBlock, QueryError, errorMessage } from '../runtime/shared';

function isRevoked(record: ApiKeyRecord): boolean {
  return Boolean(record.revoked_at);
}

function KeyCard({ record, onRevoke }: { record: ApiKeyRecord; onRevoke: () => void }) {
  const revoked = isRevoked(record);
  return (
    <Card className={cn('flex min-w-0 flex-col p-4', revoked && 'opacity-80')}>
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
            revoked ? 'bg-surface-3 text-fg-3' : 'bg-accent-soft text-accent',
          )}
        >
          <KeyRound className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-[13.5px] font-semibold text-fg">{record.name || 'Unnamed key'}</h2>
            <Badge tone={record.role === 'auditor' ? 'violet' : 'info'}>{record.role || 'developer'}</Badge>
            <Badge tone={revoked ? 'bad' : 'ok'} dot>
              {revoked ? 'revoked' : 'active'}
            </Badge>
          </div>
          <p className="mt-0.5 text-[11.5px] text-fg-3">Tenant: {record.tenant || 'default'}</p>
        </div>
      </div>

      <div className="mt-3 flex min-w-0 items-center gap-1 rounded-lg border border-line bg-surface-2 px-2.5 py-2">
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Prefix</span>
        <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg-2" title={record.key_hash_prefix}>
          {record.key_hash_prefix}
        </code>
        <CopyButton text={record.key_hash_prefix} iconOnly label="Copy key prefix" size="xs" />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 text-[11.5px]">
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Created</dt>
          <dd className="mt-0.5 text-fg-2">{formatDateTime(record.created_at)}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Last used</dt>
          <dd className="mt-0.5 text-fg-2">{record.last_used_at ? timeAgo(record.last_used_at) : 'Never'}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Revoked</dt>
          <dd className="mt-0.5 text-fg-2">{record.revoked_at ? formatDateTime(record.revoked_at) : '—'}</dd>
        </div>
      </dl>

      <div className="mt-3.5 flex justify-end">
        {revoked ? (
          <span className="text-[11px] text-fg-3">Revoked keys cannot be restored.</span>
        ) : (
          <Button variant="danger-ghost" size="xs" onClick={onRevoke}>
            <Trash2 className="h-3.5 w-3.5" /> Revoke key
          </Button>
        )}
      </div>
    </Card>
  );
}

export function KeysPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [tenant, setTenant] = useState('default');
  const [role, setRole] = useState('developer');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [issuedKey, setIssuedKey] = useState('');
  const [pageError, setPageError] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRecord | null>(null);
  const [revoking, setRevoking] = useState(false);

  const listQuery = useQuery({ queryKey: ['keys'], queryFn: api.keys.list });
  const keys = useMemo(
    () =>
      [...(listQuery.data ?? [])].sort((a, b) => {
        const revokedDiff = Number(isRevoked(a)) - Number(isRevoked(b));
        if (revokedDiff !== 0) return revokedDiff;
        return (b.created_at ?? 0) - (a.created_at ?? 0);
      }),
    [listQuery.data],
  );
  const activeCount = keys.filter((record) => !isRevoked(record)).length;

  const issue = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!name.trim() || !tenant.trim()) {
      setFormError('Enter a key name and tenant.');
      return;
    }
    setBusy(true);
    setFormError('');
    setIssuedKey('');
    setPageError('');
    try {
      const result = await api.keys.issue({ name: name.trim(), tenant: tenant.trim(), role });
      if (result.key) setIssuedKey(result.key);
      toast('API key issued', {
        description: 'Copy the secret now. It is shown only once.',
        tone: 'success',
      });
      setName('');
      await queryClient.invalidateQueries({ queryKey: ['keys'] });
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    setPageError('');
    try {
      await api.keys.revoke(revokeTarget.key_hash_prefix);
      toast('API key revoked', {
        description: revokeTarget.name ? `${revokeTarget.name} · ${revokeTarget.key_hash_prefix}` : revokeTarget.key_hash_prefix,
        tone: 'success',
      });
      setRevokeTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['keys'] });
    } catch (error) {
      setPageError(`Could not revoke key: ${errorMessage(error)}`);
      setRevokeTarget(null);
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="API Keys"
        description="Issue keys for workspace access and revoke keys you no longer trust. Raw secrets are shown only once, right after creation."
        actions={
          <>
            <Badge tone="ok" dot>
              {activeCount} active
            </Badge>
            <Button variant="secondary" size="sm" onClick={() => void listQuery.refetch()} disabled={listQuery.isFetching}>
              <RefreshCw className={cn('h-3.5 w-3.5', listQuery.isFetching && 'animate-spin')} /> Refresh
            </Button>
          </>
        }
      />

      {issuedKey && (
        <div className="mb-4 rounded-xl border border-ok/40 bg-ok-soft/60 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
            <div className="min-w-0 flex-1">
              <h2 className="text-[13px] font-semibold text-fg">Copy this key now</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-2">
                The secret is shown once and cannot be recovered later. Store it in a secrets manager, not in source control.
              </p>
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 break-all rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[12px] text-fg">
                  {issuedKey}
                </code>
                <div className="flex shrink-0 items-center gap-2">
                  <CopyButton text={issuedKey} label="Copy key" variant="primary" size="sm" showToast />
                  <Button variant="secondary" size="sm" onClick={() => setIssuedKey('')}>
                    Dismiss
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <Card className="mb-4 p-4">
        <div className="mb-3 flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Plus className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-[13.5px] font-semibold text-fg">Issue API key</h2>
            <p className="mt-0.5 text-xs text-fg-3">
              Developers can read and run. Auditors get read-only access to observability and governance views.
            </p>
          </div>
        </div>
        <form onSubmit={issue} className="grid gap-3 md:grid-cols-[1.2fr_1fr_0.9fr_auto] md:items-end">
          <Field label="Key name" htmlFor="key-name" required>
            <Input
              id="key-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. CI evaluation runner"
              disabled={busy}
            />
          </Field>
          <Field label="Tenant" htmlFor="key-tenant" required>
            <Input
              id="key-tenant"
              value={tenant}
              onChange={(event) => setTenant(event.target.value)}
              placeholder="default"
              disabled={busy}
            />
          </Field>
          <Field label="Role" htmlFor="key-role">
            <Select id="key-role" value={role} onChange={(event) => setRole(event.target.value)} disabled={busy} className="w-full">
              <option value="developer">Developer</option>
              <option value="auditor">Auditor</option>
            </Select>
          </Field>
          <Button type="submit" variant="primary" size="md" disabled={busy} className="md:mb-0">
            <KeyRound className="h-3.5 w-3.5" /> {busy ? 'Issuing…' : 'Issue key'}
          </Button>
        </form>
        {formError && (
          <div className="mt-3">
            <InlineError message={formError} />
          </div>
        )}
      </Card>

      {pageError && (
        <div className="mb-4">
          <InlineError message={pageError} />
        </div>
      )}

      {listQuery.isError ? (
        <QueryError message={`Could not load API keys: ${errorMessage(listQuery.error)}`} onRetry={() => void listQuery.refetch()} />
      ) : listQuery.isPending ? (
        <LoadingBlock label="Loading API keys…" />
      ) : keys.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="h-4.5 w-4.5" />}
          title="No API keys yet"
          description="Issue a key above to connect clients, CI jobs, or evaluation runners to ish-server."
        />
      ) : (
        <>
          <div className="mb-2 text-[11px] text-fg-3">
            {keys.length} {keys.length === 1 ? 'key' : 'keys'} · {activeCount} active
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {keys.map((record) => (
              <KeyCard key={record.key_hash_prefix} record={record} onRevoke={() => setRevokeTarget(record)} />
            ))}
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => !open && !revoking && setRevokeTarget(null)}
        title={`Revoke key “${revokeTarget?.name || revokeTarget?.key_hash_prefix || ''}”?`}
        description="Clients using this key will be rejected immediately. This action cannot be undone."
        confirmLabel="Revoke key"
        busy={revoking}
        onConfirm={() => void revoke()}
      />
    </div>
  );
}
