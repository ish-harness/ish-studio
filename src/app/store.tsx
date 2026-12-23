import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, clearStoredApiKey, getApiKey, setStoredApiKey } from '../api/client';

/* --------------------------------- Theme -------------------------------- */

export type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) return 'dark';
  try {
    const stored = localStorage.getItem('ish.theme');
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // ignore
  }
  return 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#090c13' : '#f6f7f9');
    try {
      localStorage.setItem('ish.theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const setTheme = useCallback((next: Theme) => setThemeState(next), []);
  const toggleTheme = useCallback(() => setThemeState((value) => (value === 'dark' ? 'light' : 'dark')), []);
  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

/* -------------------------------- Toasts -------------------------------- */

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}

let toastItems: ToastItem[] = [];
let toastSeq = 1;
const toastListeners = new Set<() => void>();

function emitToasts() {
  for (const listener of toastListeners) listener();
}

export function dismissToast(id: number): void {
  toastItems = toastItems.filter((item) => item.id !== id);
  emitToasts();
}

/** Show a toast in the bottom-right corner. */
export function toast(title: string, options: { description?: string; tone?: ToastTone } = {}): void {
  const item: ToastItem = {
    id: toastSeq++,
    title,
    description: options.description,
    tone: options.tone ?? 'info',
  };
  toastItems = [...toastItems, item];
  emitToasts();
  if (typeof window !== 'undefined') {
    window.setTimeout(() => dismissToast(item.id), 4200);
  }
}

export function subscribeToasts(listener: () => void): () => void {
  toastListeners.add(listener);
  return () => toastListeners.delete(listener);
}

export function getToasts(): ToastItem[] {
  return toastItems;
}

/* ------------------------------- Workspace ------------------------------ */

export interface WorkspaceContextValue {
  tenant: string;
  project: string;
  environment: string;
  projects: string[];
  setProjects: (projects: string[]) => void;
  setProject: (project: string) => void;
  setEnvironment: (environment: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function readStored(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function storeValue(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

export const ENVIRONMENTS = ['production', 'staging', 'dev'] as const;

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [project, setProjectState] = useState(() => readStored('ish.project', 'all'));
  const [environment, setEnvironmentState] = useState(() => readStored('ish.environment', 'production'));
  const [projects, setProjects] = useState<string[]>([]);
  const tenant = 'default';

  const setProject = useCallback((next: string) => {
    setProjectState(next);
    storeValue('ish.project', next);
  }, []);
  const setEnvironment = useCallback((next: string) => {
    setEnvironmentState(next);
    storeValue('ish.environment', next);
  }, []);

  const value = useMemo(
    () => ({ tenant, project, environment, projects, setProjects, setProject, setEnvironment }),
    [project, environment, projects, setProject, setEnvironment],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}

/* --------------------------------- Auth --------------------------------- */

export interface AuthContextValue {
  apiKey: string;
  connected: boolean;
  serverVersion?: string;
  connect: (key: string) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [apiKey, setApiKey] = useState<string>(() => getApiKey());
  const [connected, setConnected] = useState(false);
  const [serverVersion, setServerVersion] = useState<string>();

  useEffect(() => {
    let active = true;
    if (!apiKey) {
      setConnected(false);
      return;
    }
    api
      .status()
      .then((status) => {
        if (!active) return;
        setConnected(true);
        if (status?.version) setServerVersion(String(status.version));
      })
      .catch(() => {
        if (!active) return;
        // A wrong stored key should not lock the user out of the connect screen.
        setConnected(false);
        clearStoredApiKey();
        setApiKey('');
      });
    return () => {
      active = false;
    };
  }, [apiKey]);

  const connect = useCallback(async (key: string) => {
    const trimmed = key.trim();
    if (!trimmed) throw new Error('Enter an API key.');
    setStoredApiKey(trimmed);
    try {
      const status = await api.status();
      // api.status reads the key from sessionStorage, so make sure it is stored.
      setApiKey(trimmed);
      setConnected(true);
      if (status?.status) setServerVersion(`${status.version ?? ''}`.trim() || undefined);
    } catch (err) {
      clearStoredApiKey();
      setApiKey('');
      setConnected(false);
      throw err instanceof Error ? err : new Error('Could not connect to ish-server');
    }
  }, []);

  const signOut = useCallback(() => {
    clearStoredApiKey();
    setApiKey('');
    setConnected(false);
  }, []);

  const value = useMemo(
    () => ({ apiKey, connected, serverVersion: serverVersion || undefined, connect, signOut }),
    [apiKey, connected, serverVersion, connect, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
