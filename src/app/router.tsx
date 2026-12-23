import { Link, Outlet, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { AppShell } from './shell';
import { AnalyticsPage } from '../features/analytics/AnalyticsPage';
import { TracesPage } from '../features/traces/TracesPage';
import { DashboardsPage } from '../features/dashboards/DashboardsPage';
import { InsightsPage } from '../features/insights/InsightsPage';
import { AlertsPage } from '../features/alerts/AlertsPage';
import { DatasetsPage } from '../features/datasets/DatasetsPage';
import { ExperimentsPage } from '../features/experiments/ExperimentsPage';
import { EvaluatorsPage } from '../features/evaluators/EvaluatorsPage';
import { QueuesPage } from '../features/queues/QueuesPage';
import { PromptsPage } from '../features/prompts/PromptsPage';
import { PlaygroundPage } from '../features/playground/PlaygroundPage';
import { ModelConfigsPage } from '../features/models/ModelConfigsPage';
import { SessionsPage } from '../features/runtime/SessionsPage';
import { WorkflowsPage } from '../features/runtime/WorkflowsPage';
import { ApprovalsPage } from '../features/runtime/ApprovalsPage';
import { SideEffectsPage } from '../features/runtime/SideEffectsPage';
import { CheckpointsPage } from '../features/runtime/CheckpointsPage';
import { BlackboardPage } from '../features/runtime/BlackboardPage';
import { SkillsPage } from '../features/runtime/SkillsPage';
import { KeysPage } from '../features/governance/KeysPage';
import { AuditPage } from '../features/governance/AuditPage';
import { QuotasPage } from '../features/governance/QuotasPage';
import { AutomationsPage } from '../features/automations/AutomationsPage';

function RootLayout() {
  return (
    <AppShell>
      <Outlet />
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
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
