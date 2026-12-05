import { useMemo, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import {
  Alert,
  Box,
  Button,
  Container,
  Skeleton,
  Stack,
  Typography
} from '@mui/material';
import {
  TaskSummaryDocument,
  TasksDocument
} from '../../generated/graphql';
import { PriorityChart } from './PriorityChart';
import { SummaryStats } from './SummaryStats';
import { TaskBoard } from './TaskBoard';
import { TaskFilters } from './TaskFilters';
import {
  EMPTY_FILTERS,
  buildTaskFilter,
  groupTasksByStatus,
  mergeTaskEdges,
  type TaskFilters as Filters
} from './types';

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

  const taskFilter = useMemo(() => buildTaskFilter(filters), [filters]);
  const tasksVariables = useMemo(
    () => ({
      organizationId,
      projectId,
      filter: taskFilter,
      first: 50
    }),
    [organizationId, projectId, taskFilter]
  );
  const summaryVariables = useMemo(
    () => ({ organizationId, projectId }),
    [organizationId, projectId]
  );

  const tasksQuery = useQuery(TasksDocument, {
    variables: tasksVariables,
    notifyOnNetworkStatusChange: true,
    fetchPolicy: 'cache-and-network'
  });
  const summaryQuery = useQuery(TaskSummaryDocument, {
    variables: summaryVariables,
    fetchPolicy: 'cache-and-network'
  });

  const retry = async (): Promise<void> => {
    await Promise.all([tasksQuery.refetch(), summaryQuery.refetch()]);
  };

  const loadMore = async (): Promise<void> => {
    const endCursor =
      tasksQuery.data?.tasks.pageInfo.endCursor ??
      tasksQuery.previousData?.tasks.pageInfo.endCursor;

    if (!endCursor || tasksQuery.loading) {
      return;
    }

    await tasksQuery.fetchMore({
      variables: {
        ...tasksVariables,
        after: endCursor
      },
      updateQuery: (previous, { fetchMoreResult }) => {
        if (!fetchMoreResult) {
          return previous;
        }

        return {
          ...previous,
          tasks: {
            ...fetchMoreResult.tasks,
            edges: mergeTaskEdges(
              previous.tasks.edges,
              fetchMoreResult.tasks.edges
            ),
            pageInfo: fetchMoreResult.tasks.pageInfo
          }
        };
      }
    });
  };

  const tasksData = tasksQuery.data ?? tasksQuery.previousData;
  const summaryData = summaryQuery.data ?? summaryQuery.previousData;
  const initialLoading =
    (tasksQuery.loading && !tasksData) ||
    (summaryQuery.loading && !summaryData);

  if (initialLoading) {
    return <BoardSkeleton />;
  }

  const error = tasksQuery.error ?? summaryQuery.error;

  if (error && (!tasksData || !summaryData)) {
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
          Unable to load the task board: {error.message}
        </Alert>
      </Container>
    );
  }

  const summary = summaryData?.taskSummary;

  if (!summary) {
    return <BoardSkeleton />;
  }

  const edges = tasksData?.tasks.edges ?? [];
  const groupedTasks = groupTasksByStatus(edges);
  const emptyProject = summary.totalCount === 0;
  const filteredEmpty = !emptyProject && edges.length === 0;
  const hasFilters = Object.entries(filters).some(([, value]) => value !== '');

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

        {error ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void retry()}>
                Retry
              </Button>
            }
          >
            Some board data may be stale: {error.message}
          </Alert>
        ) : null}

        <SummaryStats summary={summary} />
        <PriorityChart summary={summary} />

        <TaskFilters
          filters={filters}
          statuses={summary.countsByStatus}
          assignees={summary.tasksPerAssignee}
          onChange={setFilters}
        />

        {emptyProject ? (
          <Alert severity="info" data-testid="empty-project">
            No tasks have been created in this project yet.
          </Alert>
        ) : null}

        {filteredEmpty ? (
          <Alert
            severity="info"
            data-testid="empty-filtered"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => setFilters(EMPTY_FILTERS)}
              >
                Clear filters
              </Button>
            }
          >
            No tasks match the current filters.
          </Alert>
        ) : null}

        {!emptyProject ? (
          <>
            <TaskBoard
              columns={summary.countsByStatus}
              groupedTasks={groupedTasks}
            />
            {tasksData?.tasks.pageInfo.hasNextPage ? (
              <Box>
                <Button
                  variant="contained"
                  onClick={() => void loadMore()}
                  disabled={tasksQuery.loading}
                >
                  {tasksQuery.loading ? 'Loading…' : 'Load more'}
                </Button>
              </Box>
            ) : null}
          </>
        ) : null}

        {hasFilters ? (
          <Typography variant="caption" color="text.secondary">
            Filters are applied server-side. Column totals remain project-wide.
          </Typography>
        ) : null}
      </Stack>
    </Container>
  );
}
