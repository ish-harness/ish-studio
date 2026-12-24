import {
  Activity,
  BellRing,
  BookmarkCheck,
  Bot,
  Braces,
  ChartLine,
  ClipboardCheck,
  Cpu,
  Database,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  MessagesSquare,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export type NavBadge = 'approvals' | 'queues' | 'sideEffects';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
  badge?: NavBadge;
}

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'observe',
    label: 'Observe',
    items: [
      { to: '/analytics', label: 'Analytics', icon: ChartLine, description: 'Prebuilt observability dashboard' },
      { to: '/traces', label: 'Traces & Threads', icon: Activity, description: 'Search runs, threads, and spans' },
      { to: '/dashboards', label: 'Dashboards', icon: LayoutDashboard, description: 'Custom chart dashboards' },
      { to: '/insights', label: 'Insights', icon: Lightbulb, description: 'Topic and failure-mode clusters' },
      { to: '/alerts', label: 'Alerts', icon: BellRing, description: 'Threshold alert rules' },
    ],
  },
  {
    id: 'test',
    label: 'Test & Improve',
    items: [
      { to: '/datasets', label: 'Datasets', icon: Database, description: 'Evaluation datasets and examples' },
      { to: '/experiments', label: 'Experiments', icon: FlaskConical, description: 'Offline runs and comparisons' },
      { to: '/evaluators', label: 'Evaluators', icon: ClipboardCheck, description: 'LLM, code, and heuristic graders' },
      { to: '/queues', label: 'Annotation Queues', icon: ListChecks, description: 'Human review and pairwise votes', badge: 'queues' },
    ],
  },
  {
    id: 'build',
    label: 'Build',
    items: [
      { to: '/prompts', label: 'Prompts', icon: Braces, description: 'Versioned prompt registry' },
      { to: '/playground', label: 'Playground', icon: Sparkles, description: 'Chat, compare, and dataset runs' },
      { to: '/models', label: 'Model Configs', icon: Cpu, description: 'Provider and model presets' },
    ],
  },
  {
    id: 'runtime',
    label: 'Runtime Control',
    items: [
      { to: '/sessions', label: 'Sessions', icon: MessagesSquare, description: 'Conversations with fork and resume' },
      { to: '/workflows', label: 'Workflows', icon: Workflow, description: 'Durable steps and memoized replay' },
      { to: '/approvals', label: 'Approvals', icon: ShieldCheck, description: 'Pending human approvals', badge: 'approvals' },
      { to: '/side-effects', label: 'Side Effects', icon: Zap, description: 'Durable external actions', badge: 'sideEffects' },
      { to: '/checkpoints', label: 'Checkpoints', icon: BookmarkCheck, description: 'Runner checkpoints' },
      { to: '/blackboard', label: 'Blackboard', icon: LayoutGrid, description: 'CAS shared state' },
      { to: '/skills', label: 'Skills', icon: Wand2, description: 'Versioned skills registry' },
    ],
  },
  {
    id: 'settings',
    label: 'Settings & Governance',
    items: [
      { to: '/automations', label: 'Automation Rules', icon: Bot, description: 'Client-side automation runner' },
      { to: '/keys', label: 'API Keys', icon: KeyRound, description: 'Issue and revoke keys' },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText, description: 'Hash-chained audit trail' },
      { to: '/quotas', label: 'Quotas & Masking', icon: ShieldAlert, description: 'Tenant quotas and masking tests' },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
}

export function findSectionFor(item: NavItem): NavSection | undefined {
  return NAV_SECTIONS.find((section) => section.items.includes(item));
}
