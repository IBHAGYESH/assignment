import { signToken } from '../../src/auth/jwt';
import {
  addMember,
  createProject,
  createStatus,
  createTask,
  resetDatabase,
  seedOrganization,
  withAdmin
} from '../helpers/db';
import { graphqlRequest, startTestServer, type TestServer } from '../helpers/api';

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
});

beforeEach(resetDatabase);

const SUMMARY_QUERY = `
  query($organizationId: ID!, $projectId: ID) {
    taskSummary(organizationId: $organizationId, projectId: $projectId) {
      totalCount
      overdueCount
      countsByStatus {
        status { id name category }
        count
      }
      tasksPerAssignee {
        membership { id removedAt user { displayName } }
        count
      }
      countsByPriority { priority count }
    }
  }
`;

function tokenFor(userId: string): string {
  return signToken(userId, server.jwtSecret);
}

async function summaryFixture() {
  const org = await seedOrganization('org');
  const member = await addMember(org.organizationId, 'member');
  const former = await addMember(org.organizationId, 'member');
  const project = await createProject(org.organizationId, 'Project');
  const secondProject = await createProject(org.organizationId, 'Second');
  const todo = await createStatus(org.organizationId, project.projectId, 'Todo', 'backlog', {
    isDefault: true,
    position: 0
  });
  const doing = await createStatus(org.organizationId, project.projectId, 'Doing', 'active', {
    position: 1
  });
  const done = await createStatus(org.organizationId, project.projectId, 'Done', 'completed', {
    position: 2
  });
  const cancelled = await createStatus(
    org.organizationId,
    project.projectId,
    'Cancelled',
    'cancelled',
    { position: 3 }
  );
  const blocked = await createStatus(org.organizationId, project.projectId, 'Blocked', 'active', {
    position: 4
  });
  const secondStatus = await createStatus(
    org.organizationId,
    secondProject.projectId,
    'Backlog',
    'backlog',
    { isDefault: true }
  );

  const timezone = 'Pacific/Kiritimati';
  await withAdmin(async (client) => {
    await client.query('UPDATE workspace_settings SET timezone = $1 WHERE organization_id = $2', [
      timezone,
      org.organizationId
    ]);
  });

  const dates = await withAdmin(async (client) =>
    client.query<{ yesterday: string; today: string; tomorrow: string }>(
      `SELECT
         ((now() AT TIME ZONE $1)::date - 1)::text AS yesterday,
         ((now() AT TIME ZONE $1)::date)::text AS today,
         ((now() AT TIME ZONE $1)::date + 1)::text AS tomorrow`,
      [timezone]
    )
  );
  const { yesterday, today, tomorrow } = dates.rows[0];

  await createTask(org.organizationId, project.projectId, doing.statusId, {
    title: 'Active overdue member',
    priority: 'high',
    assigneeMembershipId: member.membershipId,
    dueDate: yesterday
  });
  await createTask(org.organizationId, project.projectId, doing.statusId, {
    title: 'Active overdue former',
    priority: 'urgent',
    assigneeMembershipId: former.membershipId,
    dueDate: yesterday
  });
  await createTask(org.organizationId, project.projectId, todo.statusId, {
    title: 'Due today',
    priority: 'medium',
    dueDate: today
  });
  await createTask(org.organizationId, project.projectId, done.statusId, {
    title: 'Completed yesterday',
    priority: 'high',
    assigneeMembershipId: member.membershipId,
    dueDate: yesterday
  });
  await createTask(org.organizationId, project.projectId, cancelled.statusId, {
    title: 'Cancelled yesterday',
    priority: 'low',
    assigneeMembershipId: member.membershipId,
    dueDate: yesterday
  });
  await createTask(org.organizationId, secondProject.projectId, secondStatus.statusId, {
    title: 'Second project future',
    priority: 'low',
    assigneeMembershipId: member.membershipId,
    dueDate: tomorrow
  });

  await withAdmin(async (client) => {
    await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
      former.membershipId
    ]);
  });

  return {
    org,
    member,
    former,
    project,
    secondProject,
    todo,
    doing,
    done,
    cancelled,
    blocked,
    secondStatus,
    yesterday,
    today,
    tomorrow
  };
}

describe('taskSummary query', () => {
  test('returns status, assignee, priority, total, and overdue aggregates', async () => {
    const data = await summaryFixture();
    const response = await graphqlRequest(
      server.url,
      tokenFor(data.member.userId),
      SUMMARY_QUERY,
      { organizationId: data.org.organizationId }
    );

    expect(response.body.errors).toBeUndefined();
    const summary = response.body.data.taskSummary;
    expect(summary.totalCount).toBe(6);
    expect(summary.overdueCount).toBe(2);

    const countsByStatus = new Map(
      summary.countsByStatus.map(
        (row: { status: { id: string }; count: number }) => [row.status.id, row.count]
      )
    );
    expect(countsByStatus.get(data.todo.statusId)).toBe(1);
    expect(countsByStatus.get(data.doing.statusId)).toBe(2);
    expect(countsByStatus.get(data.done.statusId)).toBe(1);
    expect(countsByStatus.get(data.cancelled.statusId)).toBe(1);
    expect(countsByStatus.get(data.blocked.statusId)).toBe(0);

    const priorityCounts = new Map(
      summary.countsByPriority.map(
        (row: { priority: string; count: number }) => [row.priority, row.count]
      )
    );
    expect(priorityCounts.get('LOW')).toBe(2);
    expect(priorityCounts.get('MEDIUM')).toBe(1);
    expect(priorityCounts.get('HIGH')).toBe(2);
    expect(priorityCounts.get('URGENT')).toBe(1);

    const formerCount = summary.tasksPerAssignee.find(
      (row: { membership: { id: string } }) => row.membership.id === data.former.membershipId
    );
    expect(formerCount.count).toBe(1);
    expect(formerCount.membership.removedAt).not.toBeNull();
    expect(formerCount.membership.user.displayName).toBe('member user');

    const memberCount = summary.tasksPerAssignee.find(
      (row: { membership: { id: string } }) => row.membership.id === data.member.membershipId
    );
    expect(memberCount.count).toBe(4);
  });

  test('scopes the summary to an optional project', async () => {
    const data = await summaryFixture();
    const token = tokenFor(data.member.userId);

    const projectResponse = await graphqlRequest(
      server.url,
      token,
      SUMMARY_QUERY,
      { organizationId: data.org.organizationId, projectId: data.project.projectId }
    );
    expect(projectResponse.body.data.taskSummary.totalCount).toBe(5);

    const orgResponse = await graphqlRequest(server.url, token, SUMMARY_QUERY, {
      organizationId: data.org.organizationId
    });
    expect(orgResponse.body.data.taskSummary.totalCount).toBe(6);
  });

  test('excludes unassigned tasks from tasksPerAssignee', async () => {
    const data = await summaryFixture();
    const response = await graphqlRequest(
      server.url,
      tokenFor(data.member.userId),
      SUMMARY_QUERY,
      { organizationId: data.org.organizationId }
    );
    const assignedTotal = response.body.data.taskSummary.tasksPerAssignee.reduce(
      (total: number, row: { count: number }) => total + row.count,
      0
    );

    expect(assignedTotal).toBe(5);
  });
  test('matches direct SQL aggregates for the same scope', async () => {
    const data = await summaryFixture();
    const response = await graphqlRequest(
      server.url,
      tokenFor(data.member.userId),
      SUMMARY_QUERY,
      {
        organizationId: data.org.organizationId,
        projectId: data.project.projectId
      }
    );

    expect(response.body.errors).toBeUndefined();
    const summary = response.body.data.taskSummary;

    const direct = await withAdmin(async (client) => {
      const total = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM tasks WHERE organization_id = $1 AND project_id = $2',
        [data.org.organizationId, data.project.projectId]
      );
      const overdue = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM tasks t
         JOIN task_statuses s
           ON s.organization_id = t.organization_id
          AND s.project_id = t.project_id
          AND s.id = t.status_id
         JOIN workspace_settings ws
           ON ws.organization_id = t.organization_id
         WHERE t.organization_id = $1
           AND t.project_id = $2
           AND t.due_date IS NOT NULL
           AND t.due_date < (now() AT TIME ZONE ws.timezone)::date
           AND s.category NOT IN ('completed', 'cancelled')`,
        [data.org.organizationId, data.project.projectId]
      );
      const statuses = await client.query<{ status_id: string; count: number }>(
        `SELECT status_id, count(*)::int AS count
         FROM tasks
         WHERE organization_id = $1 AND project_id = $2
         GROUP BY status_id`,
        [data.org.organizationId, data.project.projectId]
      );
      const priorities = await client.query<{ priority: string; count: number }>(
        `SELECT priority, count(*)::int AS count
         FROM tasks
         WHERE organization_id = $1 AND project_id = $2
         GROUP BY priority`,
        [data.org.organizationId, data.project.projectId]
      );
      const assignees = await client.query<{
        assignee_membership_id: string;
        count: number;
      }>(
        `SELECT assignee_membership_id, count(*)::int AS count
         FROM tasks
         WHERE organization_id = $1
           AND project_id = $2
           AND assignee_membership_id IS NOT NULL
         GROUP BY assignee_membership_id`,
        [data.org.organizationId, data.project.projectId]
      );

      return {
        total: total.rows[0].count,
        overdue: overdue.rows[0].count,
        statuses: new Map(statuses.rows.map((row) => [row.status_id, row.count])),
        priorities: new Map(priorities.rows.map((row) => [row.priority, row.count])),
        assignees: new Map(
          assignees.rows.map((row) => [row.assignee_membership_id, row.count])
        )
      };
    });

    expect(summary.totalCount).toBe(direct.total);
    expect(summary.overdueCount).toBe(direct.overdue);

    for (const row of summary.countsByStatus as Array<{
      status: { id: string };
      count: number;
    }>) {
      expect(row.count).toBe(direct.statuses.get(row.status.id) ?? 0);
    }

    for (const row of summary.countsByPriority as Array<{
      priority: string;
      count: number;
    }>) {
      expect(row.count).toBe(direct.priorities.get(row.priority.toLowerCase()) ?? 0);
    }

    for (const row of summary.tasksPerAssignee as Array<{
      membership: { id: string };
      count: number;
    }>) {
      expect(row.count).toBe(direct.assignees.get(row.membership.id) ?? 0);
    }

    expect(summary.tasksPerAssignee).toHaveLength(direct.assignees.size);
  });
});
