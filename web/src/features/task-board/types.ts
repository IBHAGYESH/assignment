import type {
  TaskCardFragment,
  TaskFilterInput,
  TaskPriority,
  TasksQuery,
  TaskSummaryQuery
} from '../../generated/graphql';

export type TaskNode = TaskCardFragment;
export type TaskEdge = TasksQuery['tasks']['edges'][number];
export type TaskSummary = TaskSummaryQuery['taskSummary'];

export interface TaskFilters {
  statusId: string;
  assigneeMembershipId: string;
  priority: string;
  dueDateFrom: string;
  dueDateTo: string;
}

export const EMPTY_FILTERS: TaskFilters = {
  statusId: '',
  assigneeMembershipId: '',
  priority: '',
  dueDateFrom: '',
  dueDateTo: ''
};

export function buildTaskFilter(
  filters: TaskFilters
): TaskFilterInput | undefined {
  const filter: TaskFilterInput = {};

  if (filters.statusId) {
    filter.statusIds = [filters.statusId];
  }

  if (filters.assigneeMembershipId) {
    filter.assigneeMembershipIds = [filters.assigneeMembershipId];
  }

  if (filters.priority) {
    filter.priorities = [filters.priority as TaskPriority];
  }

  if (filters.dueDateFrom) {
    filter.dueDateFrom = filters.dueDateFrom;
  }

  if (filters.dueDateTo) {
    filter.dueDateTo = filters.dueDateTo;
  }

  return Object.keys(filter).length > 0 ? filter : undefined;
}

export function groupTasksByStatus(edges: TaskEdge[]): Map<string, TaskNode[]> {
  const grouped = new Map<string, TaskNode[]>();

  for (const edge of edges) {
    const existing = grouped.get(edge.node.status.id);

    if (existing) {
      existing.push(edge.node);
    } else {
      grouped.set(edge.node.status.id, [edge.node]);
    }
  }

  return grouped;
}

export function mergeTaskEdges(
  previous: TaskEdge[],
  next: TaskEdge[]
): TaskEdge[] {
  const seen = new Set(previous.map((edge) => edge.node.id));
  const merged = [...previous];

  for (const edge of next) {
    if (!seen.has(edge.node.id)) {
      seen.add(edge.node.id);
      merged.push(edge);
    }
  }

  return merged;
}

export function priorityChartData(
  summary: TaskSummary
): Array<{ priority: string; count: number }> {
  return summary.countsByPriority.map((row) => ({
    priority: row.priority.charAt(0) + row.priority.slice(1).toLowerCase(),
    count: row.count
  }));
}
