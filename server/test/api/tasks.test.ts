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

function isoDate(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

async function fixture() {
  const org = await seedOrganization('org');
  const admin = await addMember(org.organizationId, 'admin');
  const member = await addMember(org.organizationId, 'member');
  const viewer = await addMember(org.organizationId, 'viewer');
  const former = await addMember(org.organizationId, 'member');
  const firstProject = await createProject(org.organizationId, 'First');
  const secondProject = await createProject(org.organizationId, 'Second');
  const todo = await createStatus(
    org.organizationId,
    firstProject.projectId,
    'Todo',
    'backlog',
    { isDefault: true, position: 0 }
  );
  const doing = await createStatus(
    org.organizationId,
    firstProject.projectId,
    'Doing',
    'active',
    { position: 1 }
  );
  const done = await createStatus(
    org.organizationId,
    firstProject.projectId,
    'Done',
    'completed',
    { position: 2 }
  );
  const secondBacklog = await createStatus(
    org.organizationId,
    secondProject.projectId,
    'Backlog',
    'backlog',
    { isDefault: true }
  );
  const dueDates = {
    twoDaysAgo: isoDate(-2),
    yesterday: isoDate(-1),
    today: isoDate(0),
    tomorrow: isoDate(1),
    inTenDays: isoDate(10),
    threeDaysAgo: isoDate(-3),
    inThreeDays: isoDate(3),
    fiveDaysAgo: isoDate(-5)
  };

  const t1 = await createTask(org.organizationId, firstProject.projectId, doing.statusId, {
    title: 'Overdue member high',
    priority: 'high',
    assigneeMembershipId: member.membershipId,
    dueDate: dueDates.twoDaysAgo,
    createdAt: '2026-01-10T00:00:00.000Z'
  });
  const t2 = await createTask(org.organizationId, firstProject.projectId, todo.statusId, {
    title: 'Todo urgent',
    priority: 'urgent',
    assigneeMembershipId: member.membershipId,
    dueDate: dueDates.tomorrow,
    createdAt: '2026-01-09T00:00:00.000Z'
  });
  const t3 = await createTask(org.organizationId, firstProject.projectId, done.statusId, {
    title: 'Former member done',
    priority: 'medium',
    assigneeMembershipId: former.membershipId,
    dueDate: dueDates.fiveDaysAgo,
    createdAt: '2026-01-08T00:00:00.000Z'
  });
  const t4 = await createTask(org.organizationId, firstProject.projectId, todo.statusId, {
    title: 'Unassigned low',
    priority: 'low',
    dueDate: dueDates.inTenDays,
    createdAt: '2026-01-07T00:00:00.000Z'
  });
  const t5 = await createTask(
    org.organizationId,
    secondProject.projectId,
    secondBacklog.statusId,
    {
      title: 'Second project admin',
      priority: 'medium',
      assigneeMembershipId: admin.membershipId,
      dueDate: dueDates.threeDaysAgo,
      createdAt: '2026-01-06T00:00:00.000Z'
    }
  );
  const t6 = await createTask(
    org.organizationId,
    secondProject.projectId,
    secondBacklog.statusId,
    {
      title: 'Second project member',
      priority: 'high',
      assigneeMembershipId: member.membershipId,
      dueDate: dueDates.inThreeDays,
      createdAt: '2026-01-05T00:00:00.000Z'
    }
  );
  const t7 = await createTask(org.organizationId, firstProject.projectId, doing.statusId, {
    title: 'Viewer today',
    priority: 'urgent',
    assigneeMembershipId: viewer.membershipId,
    dueDate: dueDates.today,
    createdAt: '2026-01-04T00:00:00.000Z'
  });
  const t8 = await createTask(org.organizationId, firstProject.projectId, todo.statusId, {
    title: 'Member high yesterday',
    priority: 'high',
    assigneeMembershipId: member.membershipId,
    dueDate: dueDates.yesterday,
    createdAt: '2026-01-03T00:00:00.000Z'
  });

  await withAdmin(async (client) => {
    await client.query('UPDATE memberships SET removed_at = now() WHERE id = $1', [
      former.membershipId
    ]);
  });

  const otherOrg = await seedOrganization('other');
  const otherProject = await createProject(otherOrg.organizationId, 'Other');
  const otherStatus = await createStatus(
    otherOrg.organizationId,
    otherProject.projectId,
    'Backlog',
    'backlog',
    { isDefault: true }
  );
  await createTask(
    otherOrg.organizationId,
    otherProject.projectId,
    otherStatus.statusId,
    { title: 'Other org task', createdAt: '2026-01-11T00:00:00.000Z' }
  );

  return {
    org,
    admin,
    member,
    viewer,
    former,
    firstProject,
    secondProject,
    todo,
    doing,
    done,
    secondBacklog,
    otherOrg,
    otherProject,
    otherStatus,
    dueDates,
    tasks: { t1, t2, t3, t4, t5, t6, t7, t8 }
  };
}

const TASK_FIELDS = `
  id
  title
  priority
  dueDate
  createdAt
  project { id name }
  status { id name category }
  assignee { id removedAt user { id displayName } }
`;

function tokenFor(userId: string): string {
  return signToken(userId, server.jwtSecret);
}

async function fetchPage(
  token: string,
  organizationId: string,
  options: {
    projectId?: string;
    filter?: Record<string, unknown>;
    first?: number;
    after?: string;
  } = {}
) {
  const response = await graphqlRequest(
    server.url,
    token,
    `query($organizationId: ID!, $projectId: ID, $filter: TaskFilterInput, $first: Int, $after: String) {
      tasks(
        organizationId: $organizationId
        projectId: $projectId
        filter: $filter
        first: $first
        after: $after
      ) {
        edges { cursor node { ${TASK_FIELDS} } }
        pageInfo { hasNextPage endCursor }
      }
    }`,
    {
      organizationId,
      projectId: options.projectId,
      filter: options.filter,
      first: options.first,
      after: options.after
    }
  );

  return response;
}

describe('tasks query', () => {
  test('requires organizationId in the schema', async () => {
    const fixtureData = await fixture();
    const response = await graphqlRequest(
      server.url,
      tokenFor(fixtureData.member.userId),
      'query { tasks { pageInfo { hasNextPage } } }'
    );

    expect(response.body.errors).toBeDefined();
  });

  test('project is optional and crosses projects in one organization', async () => {
    const data = await fixture();
    const response = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      first: 20
    });

    expect(response.body.errors).toBeUndefined();
    const projectIds = response.body.data.tasks.edges.map(
      (edge: { node: { project: { id: string } } }) => edge.node.project.id
    );
    expect(new Set(projectIds)).toEqual(
      new Set([data.firstProject.projectId, data.secondProject.projectId])
    );
  });

  test('filters by project, status, assignee, priority, and due date', async () => {
    const data = await fixture();

    const projectResponse = await fetchPage(
      tokenFor(data.member.userId),
      data.org.organizationId,
      { projectId: data.firstProject.projectId, first: 20 }
    );
    expect(
      projectResponse.body.data.tasks.edges.every(
        (edge: { node: { project: { id: string } } }) =>
          edge.node.project.id === data.firstProject.projectId
      )
    ).toBe(true);

    const statusResponse = await fetchPage(
      tokenFor(data.member.userId),
      data.org.organizationId,
      { filter: { statusIds: [data.todo.statusId] }, first: 20 }
    );
    expect(
      statusResponse.body.data.tasks.edges.every(
        (edge: { node: { status: { id: string } } }) =>
          edge.node.status.id === data.todo.statusId
      )
    ).toBe(true);

    const assigneeResponse = await fetchPage(
      tokenFor(data.member.userId),
      data.org.organizationId,
      { filter: { assigneeMembershipIds: [data.member.membershipId] }, first: 20 }
    );
    expect(
      assigneeResponse.body.data.tasks.edges.every(
        (edge: { node: { assignee: { id: string } } }) =>
          edge.node.assignee.id === data.member.membershipId
      )
    ).toBe(true);

    const priorityResponse = await fetchPage(
      tokenFor(data.member.userId),
      data.org.organizationId,
      { filter: { priorities: ['HIGH'] }, first: 20 }
    );
    expect(
      priorityResponse.body.data.tasks.edges.every(
        (edge: { node: { priority: string } }) => edge.node.priority === 'HIGH'
      )
    ).toBe(true);

    const dueResponse = await fetchPage(
      tokenFor(data.member.userId),
      data.org.organizationId,
      {
        filter: {
          dueDateFrom: data.dueDates.twoDaysAgo,
          dueDateTo: data.dueDates.yesterday
        },
        first: 20
      }
    );
    const dueTaskIds = dueResponse.body.data.tasks.edges.map(
      (edge: { node: { id: string } }) => edge.node.id
    );
    expect(new Set(dueTaskIds)).toEqual(
      new Set([data.tasks.t1.taskId, data.tasks.t8.taskId])
    );
  });

  test('supports combined filters', async () => {
    const data = await fixture();
    const response = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      projectId: data.firstProject.projectId,
      filter: {
        statusIds: [data.doing.statusId],
        assigneeMembershipIds: [data.member.membershipId],
        priorities: ['HIGH'],
        dueDateFrom: data.dueDates.twoDaysAgo,
        dueDateTo: data.dueDates.twoDaysAgo
      },
      first: 20
    });

    expect(response.body.data.tasks.edges).toHaveLength(1);
    expect(response.body.data.tasks.edges[0].node.title).toBe('Overdue member high');
  });

  test('does not leak tasks through cross-organization project filters', async () => {
    const data = await fixture();
    const response = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      projectId: data.otherProject.projectId,
      first: 20
    });

    expect(response.body.data.tasks.edges).toEqual([]);
  });

  test('an organization B user gets no organization A data, including by guessed IDs', async () => {
    const data = await fixture();
    const token = tokenFor(data.otherOrg.ownerUserId);

    const wrongOrganization = await fetchPage(token, data.org.organizationId, { first: 5 });
    expect(wrongOrganization.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const guessedSummary = await graphqlRequest(
      server.url,
      token,
      `query($organizationId: ID!) {
        taskSummary(organizationId: $organizationId) { totalCount }
      }`,
      { organizationId: data.org.organizationId }
    );
    expect(guessedSummary.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const guessedProject = await fetchPage(token, data.otherOrg.organizationId, {
      projectId: data.firstProject.projectId,
      first: 5
    });
    expect(guessedProject.body.data.tasks.edges).toEqual([]);

    const guessedStatusAndAssignee = await fetchPage(
      token,
      data.otherOrg.organizationId,
      {
        filter: {
          statusIds: [data.doing.statusId],
          assigneeMembershipIds: [data.member.membershipId]
        },
        first: 5
      }
    );
    expect(guessedStatusAndAssignee.body.data.tasks.edges).toEqual([]);
  });

  test('paginates in created_at DESC, id DESC order without duplicates', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);
    const seen: string[] = [];
    let after: string | undefined;
    let pages = 0;

    do {
      const response = await fetchPage(token, data.org.organizationId, {
        first: 3,
        after
      });
      const edges = response.body.data.tasks.edges as Array<{
        cursor: string;
        node: { id: string; createdAt: string };
      }>;
      seen.push(...edges.map((edge) => edge.node.id));
      after = response.body.data.tasks.pageInfo.hasNextPage
        ? response.body.data.tasks.pageInfo.endCursor
        : undefined;
      pages += 1;
    } while (after && pages < 10);

    expect(seen).toHaveLength(8);
    expect(new Set(seen)).toEqual(new Set(Object.values(data.tasks).map((task) => task.taskId)));
  });

  test('pages through 55 tasks with identical timestamps without duplicates', async () => {
    const data = await fixture();
    const tieProject = await createProject(data.org.organizationId, 'Tie Project');
    const tieStatus = await createStatus(
      data.org.organizationId,
      tieProject.projectId,
      'Todo',
      'backlog',
      { isDefault: true }
    );

    await withAdmin(async (client) => {
      await client.query(
        `INSERT INTO tasks
          (organization_id, project_id, status_id, title, priority, created_at)
         SELECT $1, $2, $3, 'Tie ' || series, 'medium', '2026-02-01T00:00:00.000Z'
         FROM generate_series(1, 55) AS series`,
        [data.org.organizationId, tieProject.projectId, tieStatus.statusId]
      );
    });

    const token = tokenFor(data.member.userId);
    const seen: string[] = [];
    let after: string | undefined;
    let pages = 0;

    do {
      const response = await fetchPage(token, data.org.organizationId, {
        projectId: tieProject.projectId,
        first: 10,
        after
      });
      const edges = response.body.data.tasks.edges as Array<{
        cursor: string;
        node: { id: string };
      }>;
      seen.push(...edges.map((edge) => edge.node.id));
      after = response.body.data.tasks.pageInfo.hasNextPage
        ? response.body.data.tasks.pageInfo.endCursor
        : undefined;
      pages += 1;
    } while (after && pages < 10);

    expect(seen).toHaveLength(55);
    expect(new Set(seen).size).toBe(55);
  });

  test('uses id as the tie-breaker for identical created_at values', async () => {
    const data = await fixture();
    const tieA = await createTask(
      data.org.organizationId,
      data.firstProject.projectId,
      data.todo.statusId,
      {
        title: 'Tie A',
        createdAt: '2026-01-11T00:00:00.000Z'
      }
    );
    const tieB = await createTask(
      data.org.organizationId,
      data.firstProject.projectId,
      data.todo.statusId,
      {
        title: 'Tie B',
        createdAt: '2026-01-11T00:00:00.000Z'
      }
    );

    const response = await graphqlRequest(
      server.url,
      tokenFor(data.member.userId),
      `query($organizationId: ID!) {
        tasks(organizationId: $organizationId, first: 100) {
          edges { node { id title createdAt } }
        }
      }`,
      { organizationId: data.org.organizationId }
    );
    const edges = response.body.data.tasks.edges as Array<{
      node: { id: string; title: string; createdAt: string };
    }>;
    const tieEdges = edges.filter(
      (edge) => edge.node.title === 'Tie A' || edge.node.title === 'Tie B'
    );

    expect(tieEdges.map((edge) => edge.node.id)).toEqual([
      tieA.taskId > tieB.taskId ? tieA.taskId : tieB.taskId,
      tieA.taskId > tieB.taskId ? tieB.taskId : tieA.taskId
    ]);
  });

  test('caps page size at 100 and rejects invalid first values', async () => {
    const data = await fixture();

    await withAdmin(async (client) => {
      await client.query(
        `INSERT INTO tasks
          (organization_id, project_id, status_id, title, priority, created_at)
         SELECT $1, $2, $3, 'Bulk ' || series, 'medium', now() - (series || ' seconds')::interval
         FROM generate_series(1, 105) AS series`,
        [data.org.organizationId, data.firstProject.projectId, data.todo.statusId]
      );
    });

    const capped = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      first: 1000
    });
    expect(capped.body.data.tasks.edges).toHaveLength(100);
    expect(capped.body.data.tasks.pageInfo.hasNextPage).toBe(true);

    const invalid = await fetchPage(
      tokenFor(data.member.userId),
      data.org.organizationId,
      { first: 0 }
    );
    expect(invalid.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  test('rejects inverted due date ranges', async () => {
    const data = await fixture();
    const response = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      filter: {
        dueDateFrom: data.dueDates.yesterday,
        dueDateTo: data.dueDates.twoDaysAgo
      },
      first: 5
    });

    expect(response.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
  });

  test('rejects malformed cursors and returns empty results cleanly', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);

    const malformed = await fetchPage(token, data.org.organizationId, {
      first: 3,
      after: 'not-a-cursor'
    });
    expect(malformed.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');

    const empty = await fetchPage(token, data.org.organizationId, {
      filter: { statusIds: [data.done.statusId], priorities: ['URGENT'] },
      first: 3
    });
    expect(empty.body.data.tasks.edges).toEqual([]);
    expect(empty.body.data.tasks.pageInfo.hasNextPage).toBe(false);
    expect(empty.body.data.tasks.pageInfo.endCursor).toBeNull();
  });

  test('resolves nested project, status, assignee, and user fields', async () => {
    const data = await fixture();
    const response = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      first: 20
    });
    const formerTask = (
      response.body.data.tasks.edges as Array<{
        node: {
          title: string;
          assignee: { id: string; removedAt: string | null; user: { displayName: string } } | null;
        };
      }>
    ).find((edge) => edge.node.title === 'Former member done');

    expect(formerTask?.node.assignee?.id).toBe(data.former.membershipId);
    expect(formerTask?.node.assignee?.removedAt).not.toBeNull();
    expect(formerTask?.node.assignee?.user.displayName).toBe('member user');
  });

  test('keeps SQL query count flat from 5 to 50 tasks', async () => {
    const data = await fixture();
    const countProject = await createProject(data.org.organizationId, 'Query Count');
    const countStatus = await createStatus(
      data.org.organizationId,
      countProject.projectId,
      'Todo',
      'backlog',
      { isDefault: true }
    );
    const token = tokenFor(data.member.userId);

    for (let index = 1; index <= 5; index += 1) {
      await createTask(data.org.organizationId, countProject.projectId, countStatus.statusId, {
        title: `Flat ${index}`,
        assigneeMembershipId: data.member.membershipId
      });
    }

    server.queryLog.length = 0;
    const fiveResponse = await fetchPage(token, data.org.organizationId, {
      projectId: countProject.projectId,
      first: 100
    });
    expect(fiveResponse.body.errors).toBeUndefined();
    expect(fiveResponse.body.data.tasks.edges).toHaveLength(5);
    const fiveQueryCount = server.queryLog.length;

    await withAdmin(async (client) => {
      await client.query(
        `INSERT INTO tasks
          (organization_id, project_id, status_id, title, priority, assignee_membership_id)
         SELECT $1, $2, $3, 'Flat ' || series, 'medium', $4
         FROM generate_series(6, 50) AS series`,
        [
          data.org.organizationId,
          countProject.projectId,
          countStatus.statusId,
          data.member.membershipId
        ]
      );
    });

    server.queryLog.length = 0;
    const fiftyResponse = await fetchPage(token, data.org.organizationId, {
      projectId: countProject.projectId,
      first: 100
    });
    expect(fiftyResponse.body.errors).toBeUndefined();
    expect(fiftyResponse.body.data.tasks.edges).toHaveLength(50);
    const fiftyQueryCount = server.queryLog.length;

    expect(fiveQueryCount).toBe(fiftyQueryCount);
  });

  test('batches nested DataLoader lookups', async () => {
    const data = await fixture();
    server.queryLog.length = 0;

    const response = await fetchPage(tokenFor(data.member.userId), data.org.organizationId, {
      first: 6
    });
    expect(response.body.errors).toBeUndefined();

    const countQueries = (table: string) =>
      server.queryLog.filter((sql) => sql.includes(`from "${table}"`)).length;

    expect(countQueries('projects')).toBe(1);
    expect(countQueries('task_statuses')).toBe(1);
    expect(countQueries('users')).toBe(1);
    expect(countQueries('memberships')).toBeLessThanOrEqual(2);
  });
});
