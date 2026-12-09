import { useMemo } from 'react';
import { useQuery } from '@apollo/client/react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Skeleton,
  Stack,
  Typography
} from '@mui/material';
import { useDroppable } from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import {
  TaskColumnDocument,
  type TaskFilterInput
} from '../../generated/graphql';
import { TaskCard } from './TaskCard';
import { mergeTaskEdges, type TaskEdge, type TaskNode, type TaskSummary } from './types';

export interface TaskColumnProps {
  organizationId: string;
  projectId: string;
  status: TaskSummary['countsByStatus'][number]['status'];
  total: number;
  filter: TaskFilterInput | undefined;
  filtersActive: boolean;
  statusFilterId: string | null;
  canDrag: boolean;
  movePending: boolean;
  onComments: (task: TaskNode) => void;
}

export function TaskColumn({
  organizationId,
  projectId,
  status,
  total,
  filter,
  filtersActive,
  statusFilterId,
  canDrag,
  movePending,
  onComments
}: TaskColumnProps) {
  const variables = useMemo(
    () => ({
      organizationId,
      projectId,
      statusId: status.id,
      filter,
      first: 50
    }),
    [organizationId, projectId, status.id, filter]
  );

  const hiddenByStatusFilter =
    statusFilterId !== null && statusFilterId !== status.id;
  const query = useQuery(TaskColumnDocument, {
    variables,
    notifyOnNetworkStatusChange: true,
    fetchPolicy: 'cache-and-network',
    skip: hiddenByStatusFilter
  });

  const edges = hiddenByStatusFilter
    ? []
    : query.data?.taskColumn?.edges ?? query.previousData?.taskColumn?.edges ?? [];
  const tasks: TaskNode[] = edges.map((edge) => edge.node);
  const hasNextPage = hiddenByStatusFilter
    ? false
    : query.data?.taskColumn?.pageInfo.hasNextPage ??
      query.previousData?.taskColumn?.pageInfo.hasNextPage ??
      false;
  const loading = hiddenByStatusFilter ? false : query.loading;
  const error = hiddenByStatusFilter ? undefined : query.error;

  const { setNodeRef } = useDroppable({
    id: `column-${status.id}`,
    disabled: !canDrag || movePending || hasNextPage || loading || Boolean(error),
    data: {
      type: 'column',
      statusId: status.id,
      position: tasks.length,
      columnHasNextPage: hasNextPage,
      columnLoading: loading,
      columnError: Boolean(error)
    }
  });

  const loadMore = async (): Promise<void> => {
    const endCursor =
      query.data?.taskColumn?.pageInfo.endCursor ??
      query.previousData?.taskColumn?.pageInfo.endCursor;

    if (!endCursor || loading) {
      return;
    }

    await query.fetchMore({
      variables: { ...variables, after: endCursor },
      updateQuery: (previous, { fetchMoreResult }) => {
        if (!fetchMoreResult) {
          return previous;
        }

        return {
          ...previous,
          taskColumn: {
            ...fetchMoreResult.taskColumn,
            edges: mergeTaskEdges(
              previous.taskColumn.edges as TaskEdge[],
              fetchMoreResult.taskColumn.edges as TaskEdge[]
            ),
            pageInfo: fetchMoreResult.taskColumn.pageInfo
          }
        };
      }
    });
  };

  return (
    <Paper
      ref={setNodeRef}
      variant="outlined"
      sx={{ width: 280, flex: '0 0 280px', p: 1.5 }}
      data-testid={`column-${status.id}`}
    >
      <Stack spacing={1.5}>
        <Box>
          <Stack
            direction="row"
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Typography variant="h6" component="h2">
              {status.name}
            </Typography>
            <Chip size="small" label={total} />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Project total
          </Typography>
        </Box>

        {error ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void query.refetch()}>
                Retry
              </Button>
            }
          >
            Could not load this column.
          </Alert>
        ) : null}

        {loading && tasks.length === 0 ? (
          <Stack spacing={1} data-testid={`column-loading-${status.id}`}>
            <Skeleton variant="rounded" height={88} />
            <Skeleton variant="rounded" height={88} />
          </Stack>
        ) : null}

        {!loading && !error && tasks.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {filtersActive ? 'No tasks match filters' : 'No tasks in this column'}
          </Typography>
        ) : null}

        <SortableContext
          items={tasks.map((task) => task.id)}
          strategy={verticalListSortingStrategy}
        >
          <Stack spacing={1}>
            {tasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                canDrag={canDrag}
                movePending={movePending}
                columnHasNextPage={hasNextPage}
                columnLoading={loading}
                columnError={Boolean(error)}
                onComments={onComments}
              />
            ))}
          </Stack>
        </SortableContext>

        {hasNextPage ? (
          <Box>
            {hasNextPage ? (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                Load all tasks to reorder this column.
              </Typography>
            ) : null}
            <Button
              size="small"
              variant="outlined"
              onClick={() => void loadMore()}
              disabled={loading}
            >
              {loading ? 'Loading…' : 'Load more'}
            </Button>
          </Box>
        ) : null}
      </Stack>
    </Paper>
  );
}
