import type {
  StatusCategory,
  TaskCardFragment,
  TaskPriority,
  TasksQuery,
  TaskSummaryQuery
} from '../../generated/graphql';

export const statuses = [
  { __typename: 'TaskStatus', id: 'status-todo', name: 'Todo', category: 'BACKLOG' as StatusCategory, position: 0 },
  { __typename: 'TaskStatus', id: 'status-doing', name: 'In Progress', category: 'ACTIVE' as StatusCategory, position: 1 },
  { __typename: 'TaskStatus', id: 'status-done', name: 'Done', category: 'COMPLETED' as StatusCategory, position: 2 }
];

export const memberships = [
  {
    __typename: 'Membership',
    id: 'member-1',
    removedAt: null,
    user: { __typename: 'User', id: 'user-1', displayName: 'Ada Lovelace' }
  },
  {
    __typename: 'Membership',
    id: 'member-2',
    removedAt: '2026-01-01T00:00:00.000Z',
    user: { __typename: 'User', id: 'user-2', displayName: 'Grace Hopper' }
  }
];

export function buildTask(overrides: Partial<TaskCardFragment> = {}): TaskCardFragment {
  return {
    __typename: 'Task',
    id: 'task-default',
    title: 'Default task',
    description: null,
    priority: 'MEDIUM' as TaskPriority,
    dueDate: null,
    position: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    status: statuses[0],
    assignee: null,
    ...overrides
  } as unknown as TaskCardFragment;
}

export const defaultTasks: TaskCardFragment[] = [
  buildTask({
    id: 'task-1',
    title: 'Ship onboarding',
    priority: 'HIGH',
    dueDate: '2026-01-10',
    position: 0,
    createdAt: '2026-01-05T00:00:00.000Z',
    status: statuses[0],
    assignee: memberships[0]
  }),
  buildTask({
    id: 'task-2',
    title: 'Write release notes',
    priority: 'LOW',
    position: 1,
    createdAt: '2026-01-04T00:00:00.000Z',
    status: statuses[0]
  }),
  buildTask({
    id: 'task-3',
    title: 'Fix login regression',
    priority: 'URGENT',
    dueDate: '2026-01-02',
    position: 0,
    createdAt: '2026-01-03T00:00:00.000Z',
    status: statuses[1],
    assignee: memberships[1]
  }),
  buildTask({
    id: 'task-4',
    title: 'Publish launch notes',
    priority: 'MEDIUM',
    dueDate: '2026-01-01',
    position: 0,
    createdAt: '2026-01-02T00:00:00.000Z',
    status: statuses[2],
    assignee: memberships[0]
  }),
  buildTask({
    id: 'task-5',
    title: 'Plan Q3 roadmap',
    priority: 'HIGH',
    dueDate: '2026-01-12',
    position: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    status: statuses[0],
    assignee: memberships[0]
  })
];

export function buildSummary(
  overrides: Partial<TaskSummaryQuery['taskSummary']> = {}
): TaskSummaryQuery['taskSummary'] {
  return {
    __typename: 'TaskSummary',
    totalCount: 5,
    overdueCount: 2,
    countsByStatus: [
      { __typename: 'StatusCount', status: statuses[0], count: 3 },
      { __typename: 'StatusCount', status: statuses[1], count: 1 },
      { __typename: 'StatusCount', status: statuses[2], count: 1 }
    ],
    tasksPerAssignee: [
      { __typename: 'AssigneeCount', membership: memberships[0], count: 3 },
      { __typename: 'AssigneeCount', membership: memberships[1], count: 1 }
    ],
    countsByPriority: [
      { __typename: 'PriorityCount', priority: 'LOW', count: 1 },
      { __typename: 'PriorityCount', priority: 'MEDIUM', count: 1 },
      { __typename: 'PriorityCount', priority: 'HIGH', count: 2 },
      { __typename: 'PriorityCount', priority: 'URGENT', count: 1 }
    ],
    ...overrides
  } as unknown as TaskSummaryQuery['taskSummary'];
}

function taskSort(a: TaskCardFragment, b: TaskCardFragment): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

function cursorFor(task: TaskCardFragment): string {
  return `cursor-${task.id}`;
}

export function buildTasksPage(
  variables: Record<string, unknown> = {},
  tasks: TaskCardFragment[] = defaultTasks
): TasksQuery['tasks'] {
  const filter = (variables.filter ?? {}) as {
    statusIds?: string[];
    assigneeMembershipIds?: string[];
    priorities?: string[];
    dueDateFrom?: string;
    dueDateTo?: string;
  };

  const filtered = tasks
    .filter((task) => {
      if (filter.statusIds?.length && !filter.statusIds.includes(task.status.id)) {
        return false;
      }
      if (
        filter.assigneeMembershipIds?.length &&
        (!task.assignee || !filter.assigneeMembershipIds.includes(task.assignee.id))
      ) {
        return false;
      }
      if (filter.priorities?.length && !filter.priorities.includes(task.priority)) {
        return false;
      }
      if (filter.dueDateFrom && (!task.dueDate || task.dueDate < filter.dueDateFrom)) {
        return false;
      }
      if (filter.dueDateTo && (!task.dueDate || task.dueDate > filter.dueDateTo)) {
        return false;
      }
      return true;
    })
    .sort(taskSort);

  const after = typeof variables.after === 'string' ? variables.after : undefined;
  let start = 0;
  if (after) {
    const index = filtered.findIndex((task) => cursorFor(task) === after);
    start = index >= 0 ? index + 1 : 0;
  }

  const first = typeof variables.first === 'number' ? variables.first : 50;
  const page = filtered.slice(start, start + first);
  const edges = page.map((node) => ({
    __typename: 'TaskEdge',
    cursor: cursorFor(node),
    node
  }));

  return {
    __typename: 'TaskConnection',
    edges,
    pageInfo: {
      __typename: 'PageInfo',
      hasNextPage: start + page.length < filtered.length,
      endCursor: edges.length ? edges[edges.length - 1].cursor : null
    }
  } as unknown as TasksQuery['tasks'];
}


export function buildTaskColumnPage(
  variables: Record<string, unknown> = {},
  tasks: TaskCardFragment[] = defaultTasks
): TasksQuery['tasks'] {
  const statusId = String(variables.statusId ?? '');
  const filter = (variables.filter ?? {}) as {
    assigneeMembershipIds?: string[];
    priorities?: string[];
    dueDateFrom?: string;
    dueDateTo?: string;
    statusIds?: string[];
  };

  const filtered = tasks
    .filter((task) => task.status.id === statusId)
    .filter((task) => {
      if (
        filter.assigneeMembershipIds?.length &&
        (!task.assignee || !filter.assigneeMembershipIds.includes(task.assignee.id))
      ) {
        return false;
      }
      if (filter.priorities?.length && !filter.priorities.includes(task.priority)) {
        return false;
      }
      if (filter.dueDateFrom && (!task.dueDate || task.dueDate < filter.dueDateFrom)) {
        return false;
      }
      if (filter.dueDateTo && (!task.dueDate || task.dueDate > filter.dueDateTo)) {
        return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        a.position - b.position || a.id.localeCompare(b.id)
    );

  const after = typeof variables.after === 'string' ? variables.after : undefined;
  let start = 0;
  if (after) {
    const index = filtered.findIndex((task) => `cursor-${task.id}` === after);
    start = index >= 0 ? index + 1 : 0;
  }

  const first = typeof variables.first === 'number' ? variables.first : 50;
  const page = filtered.slice(start, start + first);
  const edges = page.map((node) => ({
    __typename: 'TaskEdge',
    cursor: `cursor-${node.id}`,
    node
  }));

  return {
    __typename: 'TaskConnection',
    edges,
    pageInfo: {
      __typename: 'PageInfo',
      hasNextPage: start + page.length < filtered.length,
      endCursor: edges.length ? edges[edges.length - 1].cursor : null
    }
  } as unknown as TasksQuery['tasks'];
}

export function buildCurrentMembership(role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER' = 'OWNER') {
  return {
    __typename: 'Membership',
    id: 'current-membership',
    role,
    removedAt: null,
    user: { __typename: 'User', id: 'current-user', displayName: 'Current User' }
  };
}


export function buildComment(
  overrides: Record<string, unknown> = {}
) {
  return {
    __typename: 'Comment',
    id: 'comment-1',
    body: 'A seeded comment',
    createdAt: '2026-01-01T00:00:00.000Z',
    author: memberships[0],
    ...overrides
  };
}
