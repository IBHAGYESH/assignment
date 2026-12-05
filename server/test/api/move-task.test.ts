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

const MOVE_MUTATION = `
  mutation MoveTask($input: MoveTaskInput!) {
    moveTask(input: $input) {
      task {
        id
        position
        status { id }
      }
    }
  }
`;

const COLUMN_QUERY = `
  query TaskColumn(
    $organizationId: ID!
    $projectId: ID!
    $statusId: ID!
    $first: Int
    $after: String
  ) {
    taskColumn(
      organizationId: $organizationId
      projectId: $projectId
      statusId: $statusId
      first: $first
      after: $after
    ) {
      edges {
        cursor
        node { id title position status { id } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

async function fixture() {
  const org = await seedOrganization('org');
  const admin = await addMember(org.organizationId, 'admin');
  const member = await addMember(org.organizationId, 'member');
  const viewer = await addMember(org.organizationId, 'viewer');
  const project = await createProject(org.organizationId, 'Project');
  const otherProject = await createProject(org.organizationId, 'Other');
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
  const otherStatus = await createStatus(
    org.organizationId,
    otherProject.projectId,
    'Other',
    'backlog',
    { isDefault: true }
  );
  const t1 = await createTask(org.organizationId, project.projectId, todo.statusId, {
    title: 'One',
    priority: 'high',
    position: 0
  });
  const t2 = await createTask(org.organizationId, project.projectId, todo.statusId, {
    title: 'Two',
    priority: 'medium',
    position: 1
  });
  const t3 = await createTask(org.organizationId, project.projectId, todo.statusId, {
    title: 'Three',
    priority: 'low',
    position: 2
  });
  const t4 = await createTask(org.organizationId, project.projectId, doing.statusId, {
    title: 'Four',
    priority: 'high',
    position: 0
  });
  const t5 = await createTask(org.organizationId, project.projectId, done.statusId, {
    title: 'Five',
    priority: 'medium',
    position: 0
  });
  const otherOrg = await seedOrganization('other');
  const otherOrgProject = await createProject(otherOrg.organizationId, 'Other Org Project');
  const otherOrgStatus = await createStatus(
    otherOrg.organizationId,
    otherOrgProject.projectId,
    'Backlog',
    'backlog',
    { isDefault: true }
  );
  const otherOrgTask = await createTask(
    otherOrg.organizationId,
    otherOrgProject.projectId,
    otherOrgStatus.statusId,
    { title: 'Other org task', position: 0 }
  );

  return {
    org,
    admin,
    member,
    viewer,
    project,
    otherProject,
    todo,
    doing,
    done,
    otherStatus,
    otherOrg,
    otherOrgProject,
    otherOrgStatus,
    otherOrgTask,
    tasks: { t1, t2, t3, t4, t5 }
  };
}

function tokenFor(userId: string): string {
  return signToken(userId, server.jwtSecret);
}

function move(
  token: string,
  organizationId: string,
  taskId: string,
  targetStatusId: string,
  targetPosition: number
) {
  return graphqlRequest(server.url, token, MOVE_MUTATION, {
    input: { organizationId, taskId, targetStatusId, targetPosition }
  });
}

function column(
  token: string,
  organizationId: string,
  projectId: string,
  statusId: string,
  first = 10,
  after?: string
) {
  return graphqlRequest(server.url, token, COLUMN_QUERY, {
    organizationId,
    projectId,
    statusId,
    first,
    after
  });
}

async function activity(organizationId: string) {
  return withAdmin(async (client) =>
    client.query<{
      event_type: string;
      actor_membership_id: string | null;
      payload: Record<string, unknown>;
    }>(
      `SELECT event_type, actor_membership_id, payload
       FROM activity_events
       WHERE organization_id = $1
       ORDER BY created_at, id`,
      [organizationId]
    )
  );
}

async function taskPositions(organizationId: string, projectId: string) {
  return withAdmin(async (client) =>
    client.query<{ id: string; status_id: string; position: number }>(
      `SELECT id, status_id, position
       FROM tasks
       WHERE organization_id = $1 AND project_id = $2
       ORDER BY status_id, position, id`,
      [organizationId, projectId]
    )
  );
}

describe('moveTask mutation', () => {
  test('lets owner, admin, and member move tasks', async () => {
    const data = await fixture();
    const orgId = data.org.organizationId;

    const responses = await Promise.all([
      move(tokenFor(data.org.ownerUserId), orgId, data.tasks.t1.taskId, data.doing.statusId, 0),
      move(tokenFor(data.admin.userId), orgId, data.tasks.t2.taskId, data.doing.statusId, 0),
      move(tokenFor(data.member.userId), orgId, data.tasks.t3.taskId, data.doing.statusId, 0)
    ]);

    for (const response of responses) {
      expect(response.body.errors).toBeUndefined();
      expect(response.body.data.moveTask.task).toBeDefined();
    }

    const positions = await taskPositions(orgId, data.project.projectId);
    const doingPositions = positions.rows
      .filter((row) => row.status_id === data.doing.statusId)
      .map((row) => row.position);
    expect(doingPositions).toEqual([0, 1, 2, 3]);
  });

  test('rejects viewers without changing tasks or activity', async () => {
    const data = await fixture();
    const response = await move(
      tokenFor(data.viewer.userId),
      data.org.organizationId,
      data.tasks.t1.taskId,
      data.doing.statusId,
      0
    );

    expect(response.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    const positions = await taskPositions(data.org.organizationId, data.project.projectId);
    expect(positions.rows.find((row) => row.id === data.tasks.t1.taskId)?.status_id).toBe(
      data.todo.statusId
    );
    expect((await activity(data.org.organizationId)).rows).toHaveLength(0);
  });

  test('rejects cross-tenant and cross-project moves without writes', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);

    const crossTenant = await move(
      token,
      data.org.organizationId,
      data.tasks.t1.taskId,
      data.otherOrgStatus.statusId,
      0
    );
    expect(crossTenant.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');

    const crossProject = await move(
      token,
      data.org.organizationId,
      data.tasks.t1.taskId,
      data.otherStatus.statusId,
      0
    );
    expect(crossProject.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');

    const foreignTask = await move(
      token,
      data.org.organizationId,
      data.otherOrgTask.taskId,
      data.doing.statusId,
      0
    );
    expect(foreignTask.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

    expect((await activity(data.org.organizationId)).rows).toHaveLength(0);
  });

  test('reorders within a column and records task_reordered', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);
    const response = await move(
      token,
      data.org.organizationId,
      data.tasks.t3.taskId,
      data.todo.statusId,
      0
    );

    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.moveTask.task.position).toBe(0);

    const page = await column(
      token,
      data.org.organizationId,
      data.project.projectId,
      data.todo.statusId
    );
    expect(page.body.data.taskColumn.edges.map((edge: { node: { id: string } }) => edge.node.id)).toEqual([
      data.tasks.t3.taskId,
      data.tasks.t1.taskId,
      data.tasks.t2.taskId
    ]);

    const events = await activity(data.org.organizationId);
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0].event_type).toBe('task_reordered');
    expect(events.rows[0].actor_membership_id).toBe(data.member.membershipId);
    expect(events.rows[0].payload).toEqual({
      old: { statusId: data.todo.statusId, position: 2 },
      new: { statusId: data.todo.statusId, position: 0 }
    });
  });

  test('moves between statuses and records task_status_changed', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);
    const response = await move(
      token,
      data.org.organizationId,
      data.tasks.t1.taskId,
      data.doing.statusId,
      0
    );

    expect(response.body.errors).toBeUndefined();
    const todoPage = await column(
      token,
      data.org.organizationId,
      data.project.projectId,
      data.todo.statusId
    );
    const doingPage = await column(
      token,
      data.org.organizationId,
      data.project.projectId,
      data.doing.statusId
    );
    expect(todoPage.body.data.taskColumn.edges.map((edge: { node: { id: string } }) => edge.node.id)).toEqual([
      data.tasks.t2.taskId,
      data.tasks.t3.taskId
    ]);
    expect(doingPage.body.data.taskColumn.edges.map((edge: { node: { id: string } }) => edge.node.id)).toEqual([
      data.tasks.t1.taskId,
      data.tasks.t4.taskId
    ]);

    const events = await activity(data.org.organizationId);
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0].event_type).toBe('task_status_changed');
    expect(events.rows[0].payload).toEqual({
      old: { statusId: data.todo.statusId, position: 0 },
      new: { statusId: data.doing.statusId, position: 0 }
    });
  });

  test('does not write activity for a no-op move', async () => {
    const data = await fixture();
    const response = await move(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.tasks.t1.taskId,
      data.todo.statusId,
      0
    );

    expect(response.body.errors).toBeUndefined();
    expect((await activity(data.org.organizationId)).rows).toHaveLength(0);
  });

  test('paginates taskColumn by position and id after moves', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);
    await move(token, data.org.organizationId, data.tasks.t3.taskId, data.todo.statusId, 0);

    const firstPage = await column(
      token,
      data.org.organizationId,
      data.project.projectId,
      data.todo.statusId,
      2
    );
    expect(firstPage.body.data.taskColumn.edges.map((edge: { node: { id: string } }) => edge.node.id)).toEqual([
      data.tasks.t3.taskId,
      data.tasks.t1.taskId
    ]);
    const cursor = firstPage.body.data.taskColumn.pageInfo.endCursor;

    const secondPage = await column(
      token,
      data.org.organizationId,
      data.project.projectId,
      data.todo.statusId,
      2,
      cursor
    );
    expect(secondPage.body.data.taskColumn.edges.map((edge: { node: { id: string } }) => edge.node.id)).toEqual([
      data.tasks.t2.taskId
    ]);
    expect(secondPage.body.data.taskColumn.edges).toHaveLength(1);
  });

  test('serializes concurrent moves and leaves contiguous unique positions', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);

    const responses = await Promise.all([
      move(token, data.org.organizationId, data.tasks.t1.taskId, data.doing.statusId, 0),
      move(token, data.org.organizationId, data.tasks.t2.taskId, data.doing.statusId, 0)
    ]);

    for (const response of responses) {
      expect(response.body.errors).toBeUndefined();
    }

    const positions = await taskPositions(data.org.organizationId, data.project.projectId);
    const doing = positions.rows
      .filter((row) => row.status_id === data.doing.statusId)
      .map((row) => row.position);
    expect(doing).toEqual([0, 1, 2]);
    expect(new Set(doing).size).toBe(doing.length);
    expect((await activity(data.org.organizationId)).rows).toHaveLength(2);
  });

  test('rejects negative target positions', async () => {
    const data = await fixture();
    const response = await move(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.tasks.t1.taskId,
      data.todo.statusId,
      -1
    );

    expect(response.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect((await activity(data.org.organizationId)).rows).toHaveLength(0);
  });

  test('returns the current membership role', async () => {
    const data = await fixture();
    const response = await graphqlRequest(
      server.url,
      tokenFor(data.viewer.userId),
      `query($organizationId: ID!) {
        currentMembership(organizationId: $organizationId) {
          id
          role
        }
      }`,
      { organizationId: data.org.organizationId }
    );

    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.currentMembership).toEqual({
      id: data.viewer.membershipId,
      role: 'VIEWER'
    });
  });
});
