import { Box, Chip, Paper, Stack, Typography } from '@mui/material';
import { TaskCard } from './TaskCard';
import type { TaskNode, TaskSummary } from './types';

export interface TaskColumnProps {
  status: TaskSummary['countsByStatus'][number]['status'];
  total: number;
  tasks: TaskNode[];
}

export function TaskColumn({ status, total, tasks }: TaskColumnProps) {
  return (
    <Paper
      variant="outlined"
      sx={{ width: 280, flex: '0 0 280px', p: 1.5 }}
      data-testid={`column-${status.id}`}
    >
      <Stack spacing={1.5}>
        <Box>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="h6" component="h2">
              {status.name}
            </Typography>
            <Chip size="small" label={total} />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Project total
          </Typography>
        </Box>
        <Stack spacing={1}>
          {tasks.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No loaded tasks
            </Typography>
          ) : (
            tasks.map((task) => <TaskCard key={task.id} task={task} />)
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}
