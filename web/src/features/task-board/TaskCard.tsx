import { Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TaskNode } from './types';

const priorityColors: Record<string, 'default' | 'success' | 'warning' | 'error'> = {
  LOW: 'default',
  MEDIUM: 'success',
  HIGH: 'warning',
  URGENT: 'error'
};

function priorityLabel(priority: string): string {
  return priority.charAt(0) + priority.slice(1).toLowerCase();
}

export interface TaskCardProps {
  task: TaskNode;
  canDrag: boolean;
  movePending: boolean;
  columnHasNextPage: boolean;
  columnLoading: boolean;
  columnError: boolean;
  onComments: (task: TaskNode) => void;
}

export function TaskCard({
  task,
  canDrag,
  movePending,
  columnHasNextPage,
  columnLoading,
  columnError,
  onComments
}: TaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({
    id: task.id,
    disabled: !canDrag || movePending || columnHasNextPage || columnLoading || columnError,
    data: {
      type: 'task',
      taskId: task.id,
      statusId: task.status.id,
      position: task.position,
      columnHasNextPage,
      columnLoading,
      columnError
    }
  });

  const assignee = task.assignee
    ? `${task.assignee.user.displayName}${task.assignee.removedAt ? ' (removed)' : ''}`
    : 'Unassigned';

  return (
    <Paper
      ref={setNodeRef}
      variant="outlined"
      sx={{
        p: 1.5,
        opacity: isDragging ? 0.5 : 1,
        transform: CSS.Transform.toString(transform),
        transition
      }}
      data-testid={`task-card-${task.id}`}
    >
      <Stack spacing={1}>
        <Stack
          direction="row"
          sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}
        >
          <Typography variant="subtitle2">{task.title}</Typography>
          <Button
            ref={setActivatorNodeRef}
            size="small"
            variant="text"
            aria-label={`Reorder ${task.title}`}
            disabled={!canDrag || movePending || columnHasNextPage || columnLoading || columnError}
            {...attributes}
            {...listeners}
          >
            Drag
          </Button>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Chip
            size="small"
            label={priorityLabel(task.priority)}
            color={priorityColors[task.priority] ?? 'default'}
          />
          <Typography variant="caption" color="text.secondary">
            {task.dueDate ? `Due ${task.dueDate}` : 'No due date'}
          </Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {assignee}
        </Typography>
        <Button
          size="small"
          variant="text"
          sx={{ alignSelf: 'flex-start' }}
          aria-label={`View comments for ${task.title}`}
          onClick={() => onComments(task)}
        >
          Comments
        </Button>
      </Stack>
    </Paper>
  );
}
