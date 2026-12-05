import { TaskBoardPage } from './features/task-board/TaskBoardPage';

export interface AppProps {
  organizationId: string;
  projectId: string;
  projectName: string;
}

export default function App({
  organizationId,
  projectId,
  projectName
}: AppProps) {
  return (
    <TaskBoardPage
      organizationId={organizationId}
      projectId={projectId}
      projectName={projectName}
    />
  );
}
