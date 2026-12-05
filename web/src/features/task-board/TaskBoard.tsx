import { Box } from '@mui/material';
import { TaskColumn } from './TaskColumn';
import type { TaskNode, TaskSummary } from './types';

export interface TaskBoardProps {
  columns: TaskSummary['countsByStatus'];
  groupedTasks: Map<string, TaskNode[]>;
}

export function TaskBoard({ columns, groupedTasks }: TaskBoardProps) {
  return (
    <Box
      data-testid="task-board"
      sx={{
        display: 'flex',
        gap: 2,
        overflowX: 'auto',
        alignItems: 'flex-start',
        pb: 1
      }}
    >
      {columns.map((column) => (
        <TaskColumn
          key={column.status.id}
          status={column.status}
          total={column.count}
          tasks={groupedTasks.get(column.status.id) ?? []}
        />
      ))}
    </Box>
  );
}
