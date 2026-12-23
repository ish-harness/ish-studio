import { createStore, type Store } from './idb';
import type {
  AlertRule,
  AnnotationQueue,
  AutomationRule,
  Dashboard,
  Dataset,
  Evaluator,
  Example,
  Experiment,
  InsightReport,
  ModelConfig,
  Prompt,
  PromptCommit,
  QueueItem,
  SavedView,
  Setting,
} from './types';

export const datasetsRepo = createStore<Dataset>('datasets');
export const examplesRepo = createStore<Example>('examples');
export const promptsRepo = createStore<Prompt>('prompts');
export const promptCommitsRepo = createStore<PromptCommit>('promptCommits');
export const evaluatorsRepo = createStore<Evaluator>('evaluators');
export const experimentsRepo = createStore<Experiment>('experiments');
export const queuesRepo = createStore<AnnotationQueue>('queues');
export const queueItemsRepo = createStore<QueueItem>('queueItems');
export const dashboardsRepo = createStore<Dashboard>('dashboards');
export const alertsRepo = createStore<AlertRule>('alerts');
export const automationsRepo = createStore<AutomationRule>('automations');
export const insightsRepo = createStore<InsightReport>('insights');
export const modelConfigsRepo = createStore<ModelConfig>('modelConfigs');
export const savedViewsRepo = createStore<SavedView>('savedViews');
export const settingsRepo = createStore<Setting>('settings');

export const REPOS = {
  datasets: datasetsRepo,
  examples: examplesRepo,
  prompts: promptsRepo,
  promptCommits: promptCommitsRepo,
  evaluators: evaluatorsRepo,
  experiments: experimentsRepo,
  queues: queuesRepo,
  queueItems: queueItemsRepo,
  dashboards: dashboardsRepo,
  alerts: alertsRepo,
  automations: automationsRepo,
  insights: insightsRepo,
  modelConfigs: modelConfigsRepo,
  savedViews: savedViewsRepo,
  settings: settingsRepo,
} as const;

export type RepoMap = typeof REPOS;
export type { Store };
