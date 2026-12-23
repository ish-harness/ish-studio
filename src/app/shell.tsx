import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { useRepoList } from '../api/studio/hooks';
import { queueItemsRepo } from '../api/studio/repos';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Input';
import { Tooltip } from '../components/ui/Overlay';
import { cn } from '../lib/cn';
import { CommandPalette } from './CommandPalette';
import { ENVIRONMENTS, useAuth, useTheme, useWorkspace } from './store';
import { ALL_NAV_ITEMS, NAV_SECTIONS, findNavItem, findSectionFor, type NavBadge } from './nav';

const COLLAPSE_KEY = 'ish.sidebar.collapsed';

interface SidebarContentProps {
  collapsed: boolean;
  badgeCounts: Record<NavBadge, number>;
  serverVersion?: string;
  onToggleCollapse?: () => void;
  onClose?: () => void;
  onNavigate?: () => void;
  onSignOut: () => void;
}

function SidebarContent({ collapsed, badgeCounts, serverVersion, onToggleCollapse, onClose, onNavigate, onSignOut }: SidebarContentProps) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center gap-2 border-b border-line px-3', collapsed && 'justify-center px-2')}>
        <Link to="/traces" onClick={onNavigate} className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" aria-label="ISH Studio home">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-accent/80 text-[11px] font-bold tracking-tight text-accent-fg shadow-sm">
            ISH
          </span>
          {!collapsed && <span className="truncate text-[15px] font-semibold tracking-[-0.02em] text-fg">Studio</span>}
        </Link>
        <div className={cn('ml-auto flex items-center gap-0.5', collapsed && 'hidden')}>
          {onToggleCollapse && (
            <Button variant="ghost" size="icon-sm" onClick={onToggleCollapse} aria-label="Collapse sidebar" title="Collapse sidebar">
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
          {onClose && (
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close navigation">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {!collapsed ? (
        <div className="mx-2.5 mt-3 flex shrink-0 items-center gap-2.5 rounded-xl border border-line bg-surface-2/70 px-2.5 py-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-semibold text-accent">L</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-fg">Local workspace</span>
            <span className="block truncate text-[11px] text-fg-3">Single server · SQLite</span>
          </span>
        </div>
      ) : (
        <div className="mx-auto mt-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-xs font-semibold text-accent" title="Local workspace">
          L
        </div>
      )}

      <nav aria-label="Studio navigation" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-1">
        {NAV_SECTIONS.map((section) => (
          <div key={section.id} className="mt-3">
            {!collapsed && <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-fg-3">{section.label}</p>}
            <div className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
                const count = item.badge ? badgeCounts[item.badge] : 0;
                const Icon = item.icon;
                const link = (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'group relative flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      collapsed && 'justify-center px-0',
                      active ? 'bg-accent-soft text-accent' : 'text-fg-2 hover:bg-surface-2 hover:text-fg',
                    )}
                  >
                    <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-fg-3 group-hover:text-fg-2')} aria-hidden="true" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                    {count > 0 &&
                      (collapsed ? (
                        <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-bad" aria-label={`${count} pending`} />
                      ) : (
                        <span className="ml-auto rounded-full bg-bad px-1.5 py-px text-[10px] font-semibold leading-4 text-white">{count}</span>
                      ))}
                  </Link>
                );
                return collapsed ? (
                  <Tooltip key={item.to} label={item.label} side="right">
                    {link}
                  </Tooltip>
                ) : (
                  link
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn('flex shrink-0 items-center gap-2 border-t border-line px-3 py-2.5', collapsed && 'flex-col px-2')}>
        {collapsed && onToggleCollapse && (
          <Button variant="ghost" size="icon-sm" onClick={onToggleCollapse} aria-label="Expand sidebar" title="Expand sidebar">
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
        )}
        <span className="flex items-center gap-2">
          <span className="relative flex h-2 w-2" title="Connected to ish-server">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-40" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-ok" />
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-fg">Connected</span>
              <span className="block truncate text-[11px] text-fg-3">ish-server{serverVersion ? ` ${serverVersion}` : ''}</span>
            </span>
          )}
        </span>
        {!collapsed && <span className="flex-1" />}
        <Button variant="ghost" size="icon-sm" onClick={onSignOut} aria-label="Sign out" title="Sign out">
          <LogOut className="h-3.5 w-3.5" />
        </Button>
      </div>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { theme, toggleTheme } = useTheme();
  const { signOut, serverVersion } = useAuth();
  const { project, setProject, projects, setProjects, environment, setEnvironment } = useWorkspace();

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Keep the sidebar closed state in localStorage.
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [collapsed]);

  // Global command palette shortcut.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const approvalsQuery = useQuery({
    queryKey: ['approvals'],
    queryFn: api.approvals.list,
    refetchInterval: 25000,
  });
  const sideEffectsQuery = useQuery({
    queryKey: ['side-effects'],
    queryFn: api.sideEffects.list,
    refetchInterval: 30000,
  });
  const { items: queueItems } = useRepoList(queueItemsRepo);
  const agentsQuery = useQuery({
    queryKey: ['shell', 'agent-names'],
    queryFn: () => api.traces.list({ limit: 100, sort: 'start_time' }),
    staleTime: 60000,
  });

  useEffect(() => {
    if (!agentsQuery.data) return;
    const names = new Set<string>();
    for (const trace of agentsQuery.data.traces ?? []) {
      if (trace.agent_name) names.add(trace.agent_name);
    }
    for (const name of agentsQuery.data.agents ?? []) names.add(name);
    setProjects([...names].sort());
  }, [agentsQuery.data, setProjects]);

  const badgeCounts = useMemo<Record<NavBadge, number>>(
    () => ({
      approvals: (approvalsQuery.data ?? []).filter((item) => item.status === 'pending').length,
      sideEffects: (sideEffectsQuery.data ?? []).filter((item) => /manualreconciliationrequired|uncertain/i.test(String(item.status ?? ''))).length,
      queues: queueItems.filter((item) => item.status === 'pending').length,
    }),
    [approvalsQuery.data, sideEffectsQuery.data, queueItems],
  );

  const item = findNavItem(pathname);
  const section = item ? findSectionFor(item) : undefined;

  return (
    <div className="flex min-h-screen w-full bg-canvas">
      <a
        href="#studio-main"
        className="sr-only z-[100] rounded-lg bg-accent px-3 py-2 text-xs font-medium text-accent-fg focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      <aside
        className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 md:flex"
        style={{ width: collapsed ? 64 : 240 }}
      >
        <SidebarContent
          collapsed={collapsed}
          badgeCounts={badgeCounts}
          serverVersion={serverVersion}
          onToggleCollapse={() => setCollapsed((value) => !value)}
          onSignOut={signOut}
        />
      </aside>

      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-fade-in md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[288px] max-w-[86vw] flex-col border-r border-line bg-surface shadow-drawer focus:outline-none data-[state=open]:animate-slide-in-left md:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Studio navigation</DialogPrimitive.Description>
            <SidebarContent
              collapsed={false}
              badgeCounts={badgeCounts}
              serverVersion={serverVersion}
              onClose={() => setMobileOpen(false)}
              onNavigate={() => setMobileOpen(false)}
              onSignOut={signOut}
            />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface/85 px-3 backdrop-blur-md sm:px-5">
          <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu className="h-4.5 w-4.5" />
          </Button>
          <div className="min-w-0">
            <p className="hidden items-center gap-1.5 text-xs text-fg-3 sm:flex">
              <span>ISH Studio</span>
              {section && (
                <>
                  <span className="text-line-strong">/</span>
                  <span>{section.label}</span>
                </>
              )}
              {item && (
                <>
                  <span className="text-line-strong">/</span>
                  <span className="font-medium text-fg">{item.label}</span>
                </>
              )}
            </p>
            <p className="truncate text-[13px] font-semibold text-fg sm:hidden">{item?.label ?? 'ISH Studio'}</p>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <Select
              aria-label="Project or agent filter"
              value={project}
              onChange={(event) => setProject(event.target.value)}
              className="hidden w-[150px] lg:inline-flex"
            >
              <option value="all">All projects</option>
              {projects.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {project !== 'all' && !projects.includes(project) && <option value={project}>{project}</option>}
            </Select>
            <Select
              aria-label="Environment"
              value={environment}
              onChange={(event) => setEnvironment(event.target.value)}
              className="hidden w-[128px] sm:inline-flex"
            >
              {ENVIRONMENTS.map((env) => (
                <option key={env} value={env}>
                  {env.charAt(0).toUpperCase() + env.slice(1)}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden h-8 items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 text-xs text-fg-3 transition-colors hover:border-line-strong hover:text-fg sm:inline-flex"
              aria-label="Open command palette"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Search or jump to…</span>
              <span className="kbd ml-2 hidden lg:inline-flex">⌘K</span>
            </button>
            <Button variant="ghost" size="icon-sm" className="sm:hidden" onClick={() => setPaletteOpen(true)} aria-label="Search">
              <Search className="h-4 w-4" />
            </Button>
            <Tooltip label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
              <Button variant="ghost" size="icon-sm" onClick={toggleTheme} aria-label="Toggle color theme">
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            </Tooltip>
            <Tooltip label="Sign out">
              <Button variant="ghost" size="icon-sm" onClick={signOut} aria-label="Sign out">
                <LogOut className="h-4 w-4" />
              </Button>
            </Tooltip>
          </div>
        </header>

        <main id="studio-main" className="mx-auto w-full max-w-[1640px] flex-1 px-3 py-4 sm:px-5 sm:py-5 lg:px-6">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

export { ALL_NAV_ITEMS };
