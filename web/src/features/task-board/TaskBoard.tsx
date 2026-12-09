import { Box } from '@mui/material';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import type { TaskFilterInput } from '../../generated/graphql';
import { TaskColumn } from './TaskColumn';
import {
  resolveMove,
  type DragSourceData,
  type DragTargetData,
  type MoveRequest
} from './move-logic';
import type { TaskNode, TaskSummary } from './types';

export interface TaskBoardProps {
  organizationId: string;
  projectId: string;
  columns: TaskSummary['countsByStatus'];
  filter: TaskFilterInput | undefined;
  filtersActive: boolean;
  canDrag: boolean;
  movePending: boolean;
  onMove: (move: MoveRequest) => void;
  onComments: (task: TaskNode) => void;
}

export function TaskBoard({
  organizationId,
  projectId,
  columns,
  filter,
  filtersActive,
  canDrag,
  movePending,
  onMove,
  onComments
}: TaskBoardProps) {
  const statusFilterId = filter?.statusIds?.[0]
    ? String(filter.statusIds[0])
    : null;
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates
    })
  );

  const handleDragEnd = (event: DragEndEvent): void => {
    const source = event.active.data.current as DragSourceData | undefined;
    const target = event.over?.data.current as DragTargetData | undefined;
    const move = resolveMove(source, target, canDrag && !movePending);

    if (move) {
      onMove(move);
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragEnd={handleDragEnd}
    >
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
            organizationId={organizationId}
            projectId={projectId}
            status={column.status}
            total={column.count}
            filter={filter}
            filtersActive={filtersActive}
            statusFilterId={statusFilterId}
            canDrag={canDrag}
            movePending={movePending}
            onComments={onComments}
          />
        ))}
      </Box>
    </DndContext>
  );
}
