import { GraphQLError } from 'graphql';
import { sql } from 'kysely';
import type { GraphQLContext } from './context';
import type {
  MembershipRow,
  TaskRow,
  TaskStatusRow,
  UserRow
} from '../db/types';
import { decodeTaskCursor, encodeTaskCursor } from './cursor';
import { dateScalar, dateTimeScalar } from './scalars';
import {
  assertDateRange,
  assertUuid,
  badUserInput,
  normalizePageSize
} from './validation';

interface TaskFilterInput {
  statusIds?: string[] | null;
  assigneeMembershipIds?: string[] | null;
  priorities?: string[] | null;
  dueDateFrom?: string | null;
  dueDateTo?: string | null;
}

interface TasksArgs {
  organizationId: string;
  projectId?: string | null;
  filter?: TaskFilterInput | null;
  first?: number | null;
  after?: string | null;
}

interface TaskSummaryArgs {
  organizationId: string;
  projectId?: string | null;
}

interface StatusCountRow {
  id: string;
  name: string;
  category: string;
  position: number;
  count: number;
}

interface AssigneeCountRow {
  assignee_membership_id: string;
  count: number;
}

interface PriorityCountRow {
  priority: string;
  count: number;
}

interface AssigneeCountParent {
  organizationId: string;
  membershipId: string;
  count: number;
}

function getLoaders(context: GraphQLContext) {
  if (!context.loaders) {
    throw new GraphQLError('Request context is not authenticated');
  }

  return context.loaders;
}

function validateUuidList(
  values: string[] | null | undefined,
  field: string
): string[] {
  const list = values ?? [];

  for (const value of list) {
    assertUuid(value, field);
  }

  return list;
}

async function me(
  _parent: unknown,
  _args: unknown,
  context: GraphQLContext
): Promise<UserRow> {
  const userId = context.requireUser();

  if (!context.trx) {
    throw new GraphQLError('Request transaction is not available');
  }

  const user = await context.trx
    .selectFrom('users')
    .selectAll()
    .where('id', '=', userId)
    .executeTakeFirst();

  if (!user) {
    throw new GraphQLError('User not found', {
      extensions: { code: 'NOT_FOUND' }
    });
  }

  return user;
}

async function tasks(
  _parent: unknown,
  args: TasksArgs,
  context: GraphQLContext
) {
  const trx = await context.requireOrganization(args.organizationId);

  if (args.projectId) {
    assertUuid(args.projectId, 'projectId');
  }

  const first = normalizePageSize(args.first);
  const filter = args.filter ?? {};
  assertDateRange(filter.dueDateFrom, filter.dueDateTo);

  const statusIds = validateUuidList(filter.statusIds, 'statusIds');
  const assigneeIds = validateUuidList(
    filter.assigneeMembershipIds,
    'assigneeMembershipIds'
  );
  const priorities = (filter.priorities ?? []).map((priority) =>
    priority.toLowerCase()
  );
  const cursor = args.after ? decodeTaskCursor(args.after) : null;

  let query = trx
    .selectFrom('tasks')
    .selectAll()
    .where('organization_id', '=', args.organizationId);

  if (args.projectId) {
    query = query.where('project_id', '=', args.projectId);
  }

  if (statusIds.length > 0) {
    query = query.where('status_id', 'in', statusIds);
  }

  if (assigneeIds.length > 0) {
    query = query.where('assignee_membership_id', 'in', assigneeIds);
  }

  if (priorities.length > 0) {
    query = query.where('priority', 'in', priorities);
  }

  if (filter.dueDateFrom) {
    query = query.where('due_date', '>=', filter.dueDateFrom);
  }

  if (filter.dueDateTo) {
    query = query.where('due_date', '<=', filter.dueDateTo);
  }

  if (cursor) {
    query = query.where((expressionBuilder) =>
      expressionBuilder.or([
        expressionBuilder('created_at', '<', cursor.createdAt),
        expressionBuilder.and([
          expressionBuilder('created_at', '=', cursor.createdAt),
          expressionBuilder('id', '<', cursor.id)
        ])
      ])
    );
  }

  const rows = await query
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(first + 1)
    .execute();

  const hasNextPage = rows.length > first;
  const page = hasNextPage ? rows.slice(0, first) : rows;
  const edges = page.map((row) => ({
    cursor: encodeTaskCursor(row.created_at, row.id),
    node: row
  }));

  return {
    edges,
    pageInfo: {
      hasNextPage,
      endCursor: edges.length > 0 ? edges[edges.length - 1].cursor : null
    }
  };
}

async function taskSummary(
  _parent: unknown,
  args: TaskSummaryArgs,
  context: GraphQLContext
) {
  const trx = await context.requireOrganization(args.organizationId);

  if (args.projectId) {
    assertUuid(args.projectId, 'projectId');
  }

  const projectTaskFilter = args.projectId
    ? sql`AND t.project_id = ${args.projectId}`
    : sql``;
  const projectStatusFilter = args.projectId
    ? sql`AND s.project_id = ${args.projectId}`
    : sql``;

  const statusRows = await sql<StatusCountRow>`
    SELECT
      s.id,
      s.name,
      s.category,
      s.position,
      count(t.id)::int AS count
    FROM task_statuses s
    LEFT JOIN tasks t
      ON t.organization_id = s.organization_id
     AND t.project_id = s.project_id
     AND t.status_id = s.id
    WHERE s.organization_id = ${args.organizationId}
      ${projectStatusFilter}
    GROUP BY s.id, s.name, s.category, s.position
    ORDER BY s.position, s.id
    LIMIT 100
  `.execute(trx);

  const totalRows = await sql<{ total: number }>`
    SELECT count(*)::int AS total
    FROM tasks t
    WHERE t.organization_id = ${args.organizationId}
      ${projectTaskFilter}
  `.execute(trx);

  const overdueRows = await sql<{ count: number }>`
    SELECT count(*)::int AS count
    FROM tasks t
    JOIN task_statuses s
      ON s.organization_id = t.organization_id
     AND s.project_id = t.project_id
     AND s.id = t.status_id
    JOIN workspace_settings ws
      ON ws.organization_id = t.organization_id
    WHERE t.organization_id = ${args.organizationId}
      ${projectTaskFilter}
      AND t.due_date IS NOT NULL
      AND t.due_date < (now() AT TIME ZONE ws.timezone)::date
      AND s.category NOT IN ('completed', 'cancelled')
  `.execute(trx);

  const assigneeRows = await sql<AssigneeCountRow>`
    SELECT t.assignee_membership_id, count(*)::int AS count
    FROM tasks t
    WHERE t.organization_id = ${args.organizationId}
      ${projectTaskFilter}
      AND t.assignee_membership_id IS NOT NULL
    GROUP BY t.assignee_membership_id
    ORDER BY count DESC, t.assignee_membership_id
    LIMIT 100
  `.execute(trx);

  const priorityRows = await sql<PriorityCountRow>`
    SELECT t.priority, count(*)::int AS count
    FROM tasks t
    WHERE t.organization_id = ${args.organizationId}
      ${projectTaskFilter}
    GROUP BY t.priority
  `.execute(trx);

  const priorityCounts = new Map(
    priorityRows.rows.map((row) => [row.priority, row.count])
  );

  return {
    totalCount: totalRows.rows[0]?.total ?? 0,
    overdueCount: overdueRows.rows[0]?.count ?? 0,
    countsByStatus: statusRows.rows.map((row) => ({
      status: row,
      count: row.count
    })),
    tasksPerAssignee: assigneeRows.rows.map((row) => ({
      organizationId: args.organizationId,
      membershipId: row.assignee_membership_id,
      count: row.count
    })),
    countsByPriority: ['low', 'medium', 'high', 'urgent'].map((priority) => ({
      priority: priority.toUpperCase(),
      count: priorityCounts.get(priority) ?? 0
    }))
  };
}

const resolvers = {
  DateTime: dateTimeScalar,
  Date: dateScalar,
  Query: {
    me,
    tasks,
    taskSummary
  },
  Task: {
    organizationId: (task: TaskRow) => task.organization_id,
    project: async (task: TaskRow, _args: unknown, context: GraphQLContext) => {
      const project = await getLoaders(context).project.load({
        organizationId: task.organization_id,
        id: task.project_id
      });

      if (!project) {
        throw new GraphQLError('Task project not found');
      }

      return project;
    },
    status: async (task: TaskRow, _args: unknown, context: GraphQLContext) => {
      const status = await getLoaders(context).status.load({
        organizationId: task.organization_id,
        id: task.status_id
      });

      if (!status) {
        throw new GraphQLError('Task status not found');
      }

      return status;
    },
    assignee: async (
      task: TaskRow,
      _args: unknown,
      context: GraphQLContext
    ) => {
      if (!task.assignee_membership_id) {
        return null;
      }

      const membership = await getLoaders(context).membership.load({
        organizationId: task.organization_id,
        id: task.assignee_membership_id
      });

      if (!membership) {
        throw new GraphQLError('Task assignee not found');
      }

      return membership;
    },
    priority: (task: TaskRow) => task.priority.toUpperCase(),
    dueDate: (task: TaskRow) => task.due_date,
    createdAt: (task: TaskRow) => task.created_at,
    updatedAt: (task: TaskRow) => task.updated_at
  },
  Membership: {
    user: async (
      membership: MembershipRow,
      _args: unknown,
      context: GraphQLContext
    ) => {
      const user = await getLoaders(context).user.load(membership.user_id);

      if (!user) {
        throw new GraphQLError('Membership user not found');
      }

      return user;
    },
    role: (membership: MembershipRow) => membership.role.toUpperCase(),
    removedAt: (membership: MembershipRow) => membership.removed_at
  },
  User: {
    displayName: (user: UserRow) => user.display_name
  },
  TaskStatus: {
    category: (status: TaskStatusRow) => status.category.toUpperCase()
  },
  AssigneeCount: {
    membership: async (
      parent: AssigneeCountParent,
      _args: unknown,
      context: GraphQLContext
    ) => {
      const membership = await getLoaders(context).membership.load({
        organizationId: parent.organizationId,
        id: parent.membershipId
      });

      if (!membership) {
        throw new GraphQLError('Assignee membership not found');
      }

      return membership;
    }
  }
};

export default resolvers;
