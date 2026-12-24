import { Columns3, FlaskConical, MessageSquare } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { Segmented } from '../../components/ui/Segmented';
import { useQueryState } from '../../lib/useQueryState';
import { ChatPanel } from './ChatPanel';
import { ComparePanel } from './ComparePanel';
import { DatasetRunnerPanel } from './DatasetRunnerPanel';

type PlaygroundTab = 'chat' | 'compare' | 'dataset';

export function PlaygroundPage() {
  const [tab, setTab] = useQueryState<PlaygroundTab>('tab', 'chat');
  const [promptParam, setPromptParam] = useQueryState<string>('prompt', '');
  const [traceParam, setTraceParam] = useQueryState<string>('trace', '');
  const [sessionParam, setSessionParam] = useQueryState<string>('session', '');
  const [skillParam, setSkillParam] = useQueryState<string>('skill', '');

  return (
    <div className="min-w-0">
      <PageHeader
        title="Playground"
        description="Chat with an agent through ish-server, compare prompt and model variants side by side, or run a dataset-backed experiment with evaluators."
      />
      <Segmented<PlaygroundTab>
        className="mb-4"
        ariaLabel="Playground mode"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'chat', label: 'Agent chat', icon: <MessageSquare className="h-3.5 w-3.5" /> },
          { value: 'compare', label: 'Compare variants', icon: <Columns3 className="h-3.5 w-3.5" /> },
          { value: 'dataset', label: 'Dataset runner', icon: <FlaskConical className="h-3.5 w-3.5" /> },
        ]}
      />

      {tab === 'chat' && (
        <ChatPanel
          promptParam={promptParam}
          traceParam={traceParam}
          sessionParam={sessionParam}
          skillParam={skillParam}
          clearPromptParam={() => setPromptParam('')}
          clearTraceParam={() => setTraceParam('')}
          clearSessionParam={() => setSessionParam('')}
          clearSkillParam={() => setSkillParam('')}
        />
      )}
      {tab === 'compare' && <ComparePanel />}
      {tab === 'dataset' && <DatasetRunnerPanel />}
    </div>
  );
}
