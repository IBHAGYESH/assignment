import { resolveMove } from '../features/task-board/move-logic';

const source = {
  type: 'task' as const,
  taskId: 'task-1',
  statusId: 'status-todo',
  position: 1,
  columnHasNextPage: false,
  columnLoading: false,
  columnError: false
};

const target = {
  type: 'task' as const,
  statusId: 'status-todo',
  position: 0,
  columnHasNextPage: false,
  columnLoading: false,
  columnError: false
};

describe('resolveMove', () => {
  test('resolves a same-column reorder', () => {
    expect(resolveMove(source, target, true)).toEqual({
      taskId: 'task-1',
      targetStatusId: 'status-todo',
      targetPosition: 0
    });
  });

  test('resolves a cross-column move', () => {
    expect(
      resolveMove(
        source,
        {
          ...target,
          statusId: 'status-doing',
          position: 2
        },
        true
      )
    ).toEqual({
      taskId: 'task-1',
      targetStatusId: 'status-doing',
      targetPosition: 2
    });
  });

  test('returns null for a no-op move', () => {
    expect(
      resolveMove(source, { ...target, position: source.position }, true)
    ).toBeNull();
  });

  test('returns null when moves are disabled', () => {
    expect(resolveMove(source, target, false)).toBeNull();
  });

  test('returns null for partially loaded, loading, or errored columns', () => {
    expect(
      resolveMove({ ...source, columnHasNextPage: true }, target, true)
    ).toBeNull();
    expect(
      resolveMove(source, { ...target, columnHasNextPage: true }, true)
    ).toBeNull();
    expect(
      resolveMove({ ...source, columnLoading: true }, target, true)
    ).toBeNull();
    expect(
      resolveMove(source, { ...target, columnError: true }, true)
    ).toBeNull();
  });
});
