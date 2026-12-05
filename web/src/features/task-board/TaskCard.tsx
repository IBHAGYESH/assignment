import { Chip, Paper, Stack, Typography } from '@mui/material';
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
}

export function TaskCard({ task }: TaskCardProps) {
  const assignee = task.assignee
    ? `${task.assignee.user.displayName}${task.assignee.removedAt ? ' (removed)' : ''}`
    : 'Unassigned';

  return (
    <Paper
      variant="outlined"
      sx={{ p: 1.5 }}
      data-testid={`task-card-${task.id}`}
    >
      <Stack spacing={1}>
        <Typography variant="subtitle2">{task.title}</Typography>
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
      </Stack>
    </Paper>
  );
}
