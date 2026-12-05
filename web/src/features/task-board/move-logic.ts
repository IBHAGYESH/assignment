export interface DragSourceData {
  type: 'task';
  taskId: string;
  statusId: string;
  position: number;
  columnHasNextPage: boolean;
  columnLoading: boolean;
  columnError: boolean;
}

export interface DragTargetData {
  type: 'task' | 'column';
  statusId: string;
  position: number;
  columnHasNextPage: boolean;
  columnLoading: boolean;
  columnError: boolean;
}

export interface MoveRequest {
  taskId: string;
  targetStatusId: string;
  targetPosition: number;
}

export function resolveMove(
  source: DragSourceData | null | undefined,
  target: DragTargetData | null | undefined,
  canMove: boolean
): MoveRequest | null {
  if (!canMove || !source || !target) {
    return null;
  }

  if (
    source.columnHasNextPage ||
    target.columnHasNextPage ||
    source.columnLoading ||
    target.columnLoading ||
    source.columnError ||
    target.columnError
  ) {
    return null;
  }

  if (
    source.statusId === target.statusId &&
    source.position === target.position
  ) {
    return null;
  }

  return {
    taskId: source.taskId,
    targetStatusId: target.statusId,
    targetPosition: target.position
  };
}
