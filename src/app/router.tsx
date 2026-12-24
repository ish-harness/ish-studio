import { Suspense, lazy } from 'react';
import {
  Link,
  Outlet,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from '@tanstack/react-router';
import { Spinner } from '../components/ui/Spinner';
import { AppShell } from './shell';

// Pages load on demand so each feature area ships in its own chunk.
const AnalyticsPage = lazy(() => import('../features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const TracesPage = lazy(() => import('../features/traces/TracesPage').then((m) => ({ default: m.TracesPage })));
const DashboardsPage = lazy(() => import('../features/dashboards/DashboardsPage').then((m) => ({ default: m.DashboardsPage })));
const InsightsPage = lazy(() => import('../features/insights/InsightsPage').then((m) => ({ default: m.InsightsPage })));
const AlertsPage = lazy(() => import('../features/alerts/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const DatasetsPage = lazy(() => import('../features/datasets/DatasetsPage').then((m) => ({ default: m.DatasetsPage })));
const ExperimentsPage = lazy(() => import('../features/experiments/ExperimentsPage').then((m) => ({ default: m.ExperimentsPage })));
const EvaluatorsPage = lazy(() => import('../features/evaluators/EvaluatorsPage').then((m) => ({ default: m.EvaluatorsPage })));
const QueuesPage = lazy(() => import('../features/queues/QueuesPage').then((m) => ({ default: m.QueuesPage })));
const PromptsPage = lazy(() => import('../features/prompts/PromptsPage').then((m) => ({ default: m.PromptsPage })));
const PlaygroundPage = lazy(() => import('../features/playground/PlaygroundPage').then((m) => ({ default: m.PlaygroundPage })));
const ModelConfigsPage = lazy(() => import('../features/models/ModelConfigsPage').then((m) => ({ default: m.ModelConfigsPage })));
const SessionsPage = lazy(() => import('../features/runtime/SessionsPage').then((m) => ({ default: m.SessionsPage })));
const WorkflowsPage = lazy(() => import('../features/runtime/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage })));
const ApprovalsPage = lazy(() => import('../features/runtime/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage })));
const SideEffectsPage = lazy(() => import('../features/runtime/SideEffectsPage').then((m) => ({ default: m.SideEffectsPage })));
const CheckpointsPage = lazy(() => import('../features/runtime/CheckpointsPage').then((m) => ({ default: m.CheckpointsPage })));
const BlackboardPage = lazy(() => import('../features/runtime/BlackboardPage').then((m) => ({ default: m.BlackboardPage })));
const SkillsPage = lazy(() => import('../features/runtime/SkillsPage').then((m) => ({ default: m.SkillsPage })));
const KeysPage = lazy(() => import('../features/governance/KeysPage').then((m) => ({ default: m.KeysPage })));
const AuditPage = lazy(() => import('../features/governance/AuditPage').then((m) => ({ default: m.AuditPage })));
const QuotasPage = lazy(() => import('../features/governance/QuotasPage').then((m) => ({ default: m.QuotasPage })));
const AutomationsPage = lazy(() => import('../features/automations/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));

function RootLayout() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="flex justify-center py-24">
            <Spinner label="Loading page…" />
          </div>
        }
      >
        <Outlet />
      </Suspense>
    </AppShell>
  );
}

function NotFoundPage() {
  return (
    <div className="flex flex-col items-center gap-2 py-24 text-center">
      <p className="eyebrow">404</p>
      <h1 className="text-xl font-semibold text-fg">Page not found</h1>
      <p className="text-sm text-fg-3">The page you requested does not exist in this workspace.</p>
      <Link to="/traces" className="link mt-2 text-sm">
        Go to Traces &amp; Threads
      </Link>
    </div>
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/traces' });
  },
});

const PAGE_DEFS = [
  ['/analytics', AnalyticsPage],
  ['/traces', TracesPage],
  ['/dashboards', DashboardsPage],
  ['/insights', InsightsPage],
  ['/alerts', AlertsPage],
  ['/datasets', DatasetsPage],
  ['/experiments', ExperimentsPage],
  ['/evaluators', EvaluatorsPage],
  ['/queues', QueuesPage],
  ['/prompts', PromptsPage],
  ['/playground', PlaygroundPage],
  ['/models', ModelConfigsPage],
  ['/sessions', SessionsPage],
  ['/workflows', WorkflowsPage],
  ['/approvals', ApprovalsPage],
  ['/side-effects', SideEffectsPage],
  ['/checkpoints', CheckpointsPage],
  ['/blackboard', BlackboardPage],
  ['/skills', SkillsPage],
  ['/automations', AutomationsPage],
  ['/keys', KeysPage],
  ['/audit', AuditPage],
  ['/quotas', QuotasPage],
] as const;

const pageRoutes = PAGE_DEFS.map(([path, component]) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component,
  }),
);

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, ...pageRoutes]),
  // Hash history keeps every route on `/` (for example `/#/traces`), so deep
  // links and page reloads work when ish-server serves `dist/` directly from
  // ISH_STUDIO_UI_DIR without an index.html fallback for unknown paths.
  history: createHashHistory(),
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
