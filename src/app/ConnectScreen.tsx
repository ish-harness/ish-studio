import { KeyRound, Loader2, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { API_BASE } from '../api/client';
import { Button } from '../components/ui/Button';
import { Field, Input } from '../components/ui/Input';
import { useAuth } from './store';

/** Full-screen connect form shown when no API key is stored in this tab. */
export function ConnectScreen() {
  const { connect } = useAuth();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await connect(key);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to ish-server');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dot-grid flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-5 flex items-center justify-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent/80 text-[13px] font-bold tracking-tight text-accent-fg shadow-pop">
            ISH
          </span>
          <span className="text-[19px] font-semibold tracking-[-0.02em] text-fg">Studio</span>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-pop">
          <div className="mb-4 flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <KeyRound className="h-4.5 w-4.5" />
            </span>
            <div>
              <h1 className="text-[16px] font-semibold text-fg">Connect to ish-server</h1>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                Sign in with a workspace API key. Every trace, prompt run, and review is saved to your server.
              </p>
            </div>
          </div>
          <form onSubmit={submit} className="space-y-3">
            <Field label="API key" htmlFor="connect-key" hint="Sent as the X-Ish-Key header. It stays in this browser tab.">
              <Input
                id="connect-key"
                name="key"
                type="password"
                autoComplete="off"
                autoFocus
                required
                placeholder="ish_..."
                value={key}
                onChange={(event) => setKey(event.target.value)}
              />
            </Field>
            {error && (
              <p className="rounded-lg border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" size="md" className="w-full" disabled={busy || !key.trim()}>
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Connecting…
                </>
              ) : (
                'Connect'
              )}
            </Button>
          </form>
          <div className="mt-4 flex items-start gap-2 border-t border-line pt-3 text-[11px] leading-relaxed text-fg-3">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Server: <code className="font-mono text-fg-2">{API_BASE || 'same origin (/api proxy)'}</code>
              <br />
              Issue keys in API Keys after you connect. Keys are revoked per prefix.
            </span>
          </div>
        </div>
        <p className="mt-4 text-center text-[11px] text-fg-3">
          Studio keeps dashboards, datasets, prompts, and queues in this browser. Traces live in ish-server.
        </p>
      </div>
    </div>
  );
}
