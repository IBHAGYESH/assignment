import { GraphQLError } from 'graphql';
import { sql } from 'kysely';
import type { GraphQLContext } from './context';
import type {
  CommentRow,
  MembershipRow,
  TaskRow,
  TaskStatusRow,
  UserRow
} from '../db/types';
import {
  decodeTaskColumnCursor,
  decodeTaskCursor,
  encodeTaskColumnCursor,
  encodeTaskCursor
} from './cursor';
import { dateScalar, dateTimeScalar } from './scalars';
import {
  assertDateRange,
  assertUuid,
  badUserInput,
  forbidden,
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

interface TaskColumnArgs {
  organizationId: string;
  projectId: string;
  statusId: string;
  filter?: TaskFilterInput | null;
  first?: number | null;
  after?: string | null;
}

interface MoveTaskInput {
  organizationId: string;
  taskId: string;
  targetStatusId: string;
  targetPosition: number;
}

interface MoveTaskArgs {
  input: MoveTaskInput;
}

interface CommentsArgs {
  organizationId: string;
  taskId: string;
}

interface AddCommentInput {
  organizationId: string;
  taskId: string;
  body: string;
}

interface AddCommentArgs {
  input: AddCommentInput;
}

interface PositionedTask {
  id: string;
  position: number;
  status_id: string;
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

async function getActiveMembership(
  trx: NonNullable<GraphQLContext['trx']>,
  organizationId: string,
  userId: string
) {
  return trx
    .selectFrom('memberships')
    .select(['id', 'role'])
    .where('organization_id', '=', organizationId)
    .where('user_id', '=', userId)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
}

async function currentMembership(
  _parent: unknown,
  args: { organizationId: string },
  context: GraphQLContext
) {
  const trx = await context.requireOrganization(args.organizationId);
  const userId = context.requireUser();
  const membership = await getActiveMembership(trx, args.organizationId, userId);

  if (!membership) {
    throw forbidden('You are not a member of this organization');
  }

  return trx
    .selectFrom('memberships')
    .selectAll()
    .where('id', '=', membership.id)
    .executeTakeFirstOrThrow();
}

async function taskColumn(
  _parent: unknown,
  args: TaskColumnArgs,
  context: GraphQLContext
) {
  const trx = await context.requireOrganization(args.organizationId);
  assertUuid(args.projectId, 'projectId');
  assertUuid(args.statusId, 'statusId');

  const first = normalizePageSize(args.first);
  const filter = args.filter ?? {};
  assertDateRange(filter.dueDateFrom, filter.dueDateTo);

  if (
    filter.statusIds?.length &&
    (filter.statusIds.length !== 1 || filter.statusIds[0] !== args.statusId)
  ) {
    throw badUserInput('taskColumn filter.statusIds must match statusId');
  }

  const assigneeIds = validateUuidList(
    filter.assigneeMembershipIds,
    'assigneeMembershipIds'
  );
  const priorities = (filter.priorities ?? []).map((priority) =>
    priority.toLowerCase()
  );
  const cursor = args.after ? decodeTaskColumnCursor(args.after) : null;

  let query = trx
    .selectFrom('tasks')
    .selectAll()
    .where('organization_id', '=', args.organizationId)
    .where('project_id', '=', args.projectId)
    .where('status_id', '=', args.statusId);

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
        expressionBuilder('position', '>', cursor.position),
        expressionBuilder.and([
          expressionBuilder('position', '=', cursor.position),
          expressionBuilder('id', '>', cursor.id)
        ])
      ])
    );
  }

  const rows = await query
    .orderBy('position', 'asc')
    .orderBy('id', 'asc')
    .limit(first + 1)
    .execute();

  const hasNextPage = rows.length > first;
  const page = hasNextPage ? rows.slice(0, first) : rows;
  const edges = page.map((row) => ({
    cursor: encodeTaskColumnCursor(row.position, row.id),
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

async function comments(
  _parent: unknown,
  args: CommentsArgs,
  context: GraphQLContext
) {
  const trx = await context.requireOrganization(args.organizationId);
  assertUuid(args.taskId, 'taskId');

  const task = await trx
    .selectFrom('tasks')
    .select(['id'])
    .where('organization_id', '=', args.organizationId)
    .where('id', '=', args.taskId)
    .executeTakeFirst();

  if (!task) {
    throw new GraphQLError('Task not found in this organization', {
      extensions: { code: 'NOT_FOUND' }
    });
  }

  return trx
    .selectFrom('comments')
    .selectAll()
    .where('organization_id', '=', args.organizationId)
    .where('task_id', '=', args.taskId)
    .where('deleted_at', 'is', null)
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
    .execute();
}

async function addComment(
  _parent: unknown,
  args: AddCommentArgs,
  context: GraphQLContext
) {
  const { organizationId, taskId, body: rawBody } = args.input;
  const userId = context.requireUser();
  const trx = await context.requireOrganization(organizationId);
  assertUuid(taskId, 'taskId');

  const body = rawBody.trim();

  if (body.length === 0) {
    throw badUserInput('Comment body cannot be empty');
  }

  if ([...body].length > 2000) {
    throw badUserInput('Comment body must be 2,000 characters or fewer');
  }

  const membership = await getActiveMembership(trx, organizationId, userId);

  if (!membership) {
    throw forbidden('You are not a member of this organization');
  }

  if (!['owner', 'admin', 'member'].includes(membership.role)) {
    throw forbidden('Viewers cannot comment');
  }

  const task = await trx
    .selectFrom('tasks')
    .select(['id'])
    .where('organization_id', '=', organizationId)
    .where('id', '=', taskId)
    .executeTakeFirst();

  if (!task) {
    throw new GraphQLError('Task not found in this organization', {
      extensions: { code: 'NOT_FOUND' }
    });
  }

  const comment = await trx
    .insertInto('comments')
    .values({
      organization_id: organizationId,
      task_id: taskId,
      author_membership_id: membership.id,
      body
    })
    .returning(['id'])
    .executeTakeFirstOrThrow();

  return comment.id;
}

async function moveTask(
  _parent: unknown,
  args: MoveTaskArgs,
  context: GraphQLContext
) {
  const { organizationId, taskId, targetStatusId, targetPosition } = args.input;
  const userId = context.requireUser();
  const trx = await context.requireOrganization(organizationId);
  assertUuid(taskId, 'taskId');
  assertUuid(targetStatusId, 'targetStatusId');

  if (!Number.isInteger(targetPosition) || targetPosition < 0) {
    throw badUserInput('targetPosition must be a non-negative integer');
  }

  const membership = await getActiveMembership(trx, organizationId, userId);

  if (!membership) {
    throw forbidden('You are not a member of this organization');
  }

  if (!['owner', 'admin', 'member'].includes(membership.role)) {
    throw forbidden('Viewers cannot move tasks');
  }

  const initialTask = await trx
    .selectFrom('tasks')
    .select(['id', 'project_id'])
    .where('organization_id', '=', organizationId)
    .where('id', '=', taskId)
    .executeTakeFirst();

  if (!initialTask) {
    throw new GraphQLError('Task not found', {
      extensions: { code: 'NOT_FOUND' }
    });
  }

  await sql`
    SELECT pg_advisory_xact_lock(
      hashtext(${`task-move:${organizationId}:${initialTask.project_id}`})::bigint
    )
  `.execute(trx);

  const task = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('organization_id', '=', organizationId)
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();

  if (!task) {
    throw new GraphQLError('Task not found', {
      extensions: { code: 'NOT_FOUND' }
    });
  }

  const targetStatus = await trx
    .selectFrom('task_statuses')
    .select(['id'])
    .where('organization_id', '=', organizationId)
    .where('project_id', '=', task.project_id)
    .where('id', '=', targetStatusId)
    .executeTakeFirst();

  if (!targetStatus) {
    throw badUserInput('targetStatusId must belong to the task project');
  }

  const sourceStatusId = task.status_id;
  const sourceTasks = await trx
    .selectFrom('tasks')
    .select(['id', 'position', 'status_id'])
    .where('organization_id', '=', organizationId)
    .where('project_id', '=', task.project_id)
    .where('status_id', '=', sourceStatusId)
    .orderBy('position', 'asc')
    .orderBy('id', 'asc')
    .execute();

  const targetTasks =
    sourceStatusId === targetStatusId
      ? sourceTasks
      : await trx
          .selectFrom('tasks')
          .select(['id', 'position', 'status_id'])
          .where('organization_id', '=', organizationId)
          .where('project_id', '=', task.project_id)
          .where('status_id', '=', targetStatusId)
          .orderBy('position', 'asc')
          .orderBy('id', 'asc')
          .execute();

  const sourceList: PositionedTask[] = sourceTasks
    .filter((row) => row.id !== task.id)
    .map((row) => ({ ...row }));
  const targetList: PositionedTask[] =
    sourceStatusId === targetStatusId
      ? sourceList.map((row) => ({ ...row }))
      : targetTasks.map((row) => ({ ...row }));

  const clampedPosition = Math.min(targetPosition, targetList.length);

  if (sourceStatusId === targetStatusId && clampedPosition === task.position) {
    return { task };
  }

  targetList.splice(clampedPosition, 0, {
    id: task.id,
    position: clampedPosition,
    status_id: targetStatusId
  });

  const updates: Array<{
    id: string;
    statusId: string;
    position: number;
  }> = [];

  if (sourceStatusId !== targetStatusId) {
    sourceList.forEach((row, index) => {
      if (row.position !== index) {
        updates.push({ id: row.id, statusId: sourceStatusId, position: index });
      }
    });
  }

  targetList.forEach((row, index) => {
    if (row.id === task.id || row.position !== index) {
      updates.push({ id: row.id, statusId: targetStatusId, position: index });
    }
  });

  for (const update of updates) {
    await trx
      .updateTable('tasks')
      .set({
        status_id: update.statusId,
        position: update.position
      })
      .where('id', '=', update.id)
      .execute();
  }

  const eventType =
    sourceStatusId === targetStatusId
      ? 'task_reordered'
      : 'task_status_changed';
  const payload = JSON.stringify({
    old: { statusId: sourceStatusId, position: task.position },
    new: { statusId: targetStatusId, position: clampedPosition }
  });

  await sql`
    INSERT INTO activity_events
      (organization_id, task_id, actor_membership_id, event_type, payload)
    VALUES (
      ${organizationId},
      ${task.id},
      ${membership.id},
      ${eventType},
      ${payload}::jsonb
    )
  `.execute(trx);

  const updatedTask = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('id', '=', task.id)
    .executeTakeFirstOrThrow();

  return { task: updatedTask };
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
    taskSummary,
    taskColumn,
    currentMembership,
    comments
  },
  Mutation: {
    moveTask,
    addComment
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
  Comment: {
    createdAt: (comment: CommentRow) => comment.created_at,
    author: async (
      comment: CommentRow,
      _args: unknown,
      context: GraphQLContext
    ) => {
      if (!comment.author_membership_id) {
        return null;
      }

      return getLoaders(context).membership.load({
        organizationId: comment.organization_id,
        id: comment.author_membership_id
      });
    }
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
