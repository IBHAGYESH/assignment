import { useMemo, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import {
  Alert,
  Box,
  Button,
  Container,
  LinearProgress,
  Skeleton,
  Stack,
  Typography
} from '@mui/material';
import {
  CurrentMembershipDocument,
  TaskSummaryDocument
} from '../../generated/graphql';
import { CommentsDialog } from './CommentsDialog';
import { PriorityChart } from './PriorityChart';
import { SummaryStats } from './SummaryStats';
import { TaskBoard } from './TaskBoard';
import { TaskFilters } from './TaskFilters';
import {
  EMPTY_FILTERS,
  buildTaskFilter,
  type TaskFilters as Filters,
  type TaskNode
} from './types';
import { useMoveTask } from './useMoveTask';

export interface TaskBoardPageProps {
  organizationId: string;
  projectId: string;
  projectName: string;
}

function BoardSkeleton() {
  return (
    <Container maxWidth={false} sx={{ py: 4 }} data-testid="board-loading">
      <Stack spacing={2}>
        <Skeleton variant="text" width={240} height={48} />
        <Stack direction="row" spacing={2}>
          <Skeleton variant="rounded" width={160} height={96} />
          <Skeleton variant="rounded" width={160} height={96} />
        </Stack>
        <Skeleton variant="rounded" width="100%" height={220} />
        <Stack direction="row" spacing={2}>
          <Skeleton variant="rounded" width={280} height={260} />
          <Skeleton variant="rounded" width={280} height={260} />
          <Skeleton variant="rounded" width={280} height={260} />
        </Stack>
      </Stack>
    </Container>
  );
}

export function TaskBoardPage({
  organizationId,
  projectId,
  projectName
}: TaskBoardPageProps) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [commentTask, setCommentTask] = useState<TaskNode | null>(null);

  const taskFilter = useMemo(() => buildTaskFilter(filters), [filters]);
  const filtersActive = Object.values(filters).some((value) => value !== '');
  const summaryVariables = useMemo(
    () => ({ organizationId, projectId }),
    [organizationId, projectId]
  );

  const summaryQuery = useQuery(TaskSummaryDocument, {
    variables: summaryVariables,
    fetchPolicy: 'cache-and-network'
  });
  const membershipQuery = useQuery(CurrentMembershipDocument, {
    variables: { organizationId },
    fetchPolicy: 'cache-and-network'
  });
  const move = useMoveTask({ organizationId });

  const retry = async (): Promise<void> => {
    await Promise.all([summaryQuery.refetch(), membershipQuery.refetch()]);
  };

  const summaryData = summaryQuery.data ?? summaryQuery.previousData;
  const summary = summaryData?.taskSummary;

  if (summaryQuery.loading && !summary) {
    return <BoardSkeleton />;
  }

  if (summaryQuery.error && !summary) {
    return (
      <Container maxWidth={false} sx={{ py: 4 }}>
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => void retry()}>
              Retry
            </Button>
          }
        >
          Unable to load the task board: {summaryQuery.error.message}
        </Alert>
      </Container>
    );
  }

  if (!summary) {
    return <BoardSkeleton />;
  }

  const membership =
    membershipQuery.data?.currentMembership ??
    membershipQuery.previousData?.currentMembership;
  const isViewer = membership?.role === 'VIEWER';
  const canDrag =
    Boolean(membership) &&
    !isViewer &&
    !filtersActive &&
    !move.loading;
  const canComment = Boolean(membership) && !isViewer;
  const emptyProject = summary.totalCount === 0;
  const pageError = summaryQuery.error ?? membershipQuery.error;

  return (
    <Container maxWidth={false} sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Typography variant="h4" component="h1">
            {projectName}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Project totals are unfiltered. Filters affect task cards only.
          </Typography>
        </Box>

        {pageError ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void retry()}>
                Retry
              </Button>
            }
          >
            Some board data may be stale: {pageError.message}
          </Alert>
        ) : null}

        {move.error ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void move.retry()}>
                Retry move
              </Button>
            }
          >
            Could not move task: {move.error}
          </Alert>
        ) : null}

        {move.loading ? <LinearProgress data-testid="move-pending" /> : null}

        <SummaryStats summary={summary} />
        <PriorityChart summary={summary} />

        <TaskFilters
          filters={filters}
          statuses={summary.countsByStatus}
          assignees={summary.tasksPerAssignee}
          onChange={setFilters}
        />

        {isViewer ? (
          <Alert severity="info" data-testid="viewer-readonly">
            View only. Viewers cannot move tasks.
          </Alert>
        ) : null}

        {filtersActive ? (
          <Alert severity="info" data-testid="drag-disabled-filters">
            Clear filters to reorder tasks.
          </Alert>
        ) : null}

        {emptyProject ? (
          <Alert severity="info" data-testid="empty-project">
            No tasks have been created in this project yet.
          </Alert>
        ) : null}

        {!emptyProject ? (
          <TaskBoard
            organizationId={organizationId}
            projectId={projectId}
            columns={summary.countsByStatus}
            filter={taskFilter}
            filtersActive={filtersActive}
            canDrag={canDrag}
            movePending={move.loading}
            onMove={(request) => void move.execute(request)}
            onComments={setCommentTask}
          />
        ) : null}

        {filtersActive ? (
          <Typography variant="caption" color="text.secondary">
            Filters are applied server-side. Column totals remain project-wide.
          </Typography>
        ) : null}
      </Stack>

      <CommentsDialog
        open={Boolean(commentTask)}
        task={commentTask}
        organizationId={organizationId}
        canComment={canComment}
        onClose={() => setCommentTask(null)}
      />
    </Container>
  );
}
