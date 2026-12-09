import { signToken } from '../../src/auth/jwt';
import {
  addMember,
  createProject,
  createStatus,
  createTask,
  resetDatabase,
  seedOrganization,
  withAdmin,
  withAppContextCommitted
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

const COMMENTS_QUERY = `
  query Comments($organizationId: ID!, $taskId: ID!) {
    comments(organizationId: $organizationId, taskId: $taskId) {
      id
      body
      createdAt
      author {
        id
        user { id displayName }
      }
    }
  }
`;

const ADD_COMMENT_MUTATION = `
  mutation AddComment($input: AddCommentInput!) {
    addComment(input: $input)
  }
`;

async function fixture() {
  const org = await seedOrganization('org');
  const admin = await addMember(org.organizationId, 'admin');
  const member = await addMember(org.organizationId, 'member');
  const viewer = await addMember(org.organizationId, 'viewer');
  const project = await createProject(org.organizationId, 'Project');
  const status = await createStatus(org.organizationId, project.projectId, 'Todo', 'backlog', {
    isDefault: true
  });
  const task = await createTask(org.organizationId, project.projectId, status.statusId, {
    title: 'Commented task'
  });
  const otherOrg = await seedOrganization('other');
  const otherProject = await createProject(otherOrg.organizationId, 'Other');
  const otherStatus = await createStatus(
    otherOrg.organizationId,
    otherProject.projectId,
    'Todo',
    'backlog',
    { isDefault: true }
  );
  const otherTask = await createTask(
    otherOrg.organizationId,
    otherProject.projectId,
    otherStatus.statusId,
    { title: 'Other task' }
  );

  return { org, admin, member, viewer, project, status, task, otherOrg, otherTask };
}

function tokenFor(userId: string): string {
  return signToken(userId, server.jwtSecret);
}

async function comments(token: string, organizationId: string, taskId: string) {
  return graphqlRequest(server.url, token, COMMENTS_QUERY, {
    organizationId,
    taskId
  });
}

async function addComment(
  token: string,
  organizationId: string,
  taskId: string,
  body: string
) {
  return graphqlRequest(server.url, token, ADD_COMMENT_MUTATION, {
    input: { organizationId, taskId, body }
  });
}

async function commentCount(organizationId: string, taskId: string): Promise<number> {
  return withAdmin(async (client) => {
    const result = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM comments WHERE organization_id = $1 AND task_id = $2',
      [organizationId, taskId]
    );
    return Number(result.rows[0].count);
  });
}

async function storedBody(commentId: string): Promise<string> {
  return withAdmin(async (client) => {
    const result = await client.query<{ body: string }>(
      'SELECT body FROM comments WHERE id = $1',
      [commentId]
    );
    return result.rows[0].body;
  });
}

describe('comments', () => {
  test('owner, admin, and member can add comments and read them back', async () => {
    const data = await fixture();

    for (const userId of [data.org.ownerUserId, data.admin.userId, data.member.userId]) {
      const response = await addComment(
        tokenFor(userId),
        data.org.organizationId,
        data.task.taskId,
        '  A useful comment  '
      );
      expect(response.body.errors).toBeUndefined();
      expect(typeof response.body.data.addComment).toBe('string');
    }

    expect(await commentCount(data.org.organizationId, data.task.taskId)).toBe(3);

    const response = await comments(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.task.taskId
    );
    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.comments).toHaveLength(3);
    expect(response.body.data.comments[0]).toMatchObject({
      body: 'A useful comment',
      author: {
        id: data.org.ownerMembershipId,
        user: { displayName: 'org owner' }
      }
    });
  });

  test('viewers can read comments but cannot add them', async () => {
    const data = await fixture();
    const existing = await addComment(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.task.taskId,
      'Existing comment'
    );

    const viewerRead = await comments(
      tokenFor(data.viewer.userId),
      data.org.organizationId,
      data.task.taskId
    );
    expect(viewerRead.body.errors).toBeUndefined();
    expect(viewerRead.body.data.comments).toHaveLength(1);

    const viewerWrite = await addComment(
      tokenFor(data.viewer.userId),
      data.org.organizationId,
      data.task.taskId,
      'Viewer comment'
    );
    expect(viewerWrite.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(await commentCount(data.org.organizationId, data.task.taskId)).toBe(1);
  });

  test('rejects cross-tenant task reads and writes without leaking data', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);

    const read = await comments(token, data.org.organizationId, data.otherTask.taskId);
    expect(read.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    expect(read.body.errors?.[0]?.extensions?.stacktrace).toBeUndefined();

    const write = await addComment(
      token,
      data.org.organizationId,
      data.otherTask.taskId,
      'Cross-tenant comment'
    );
    expect(write.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    expect(write.body.errors?.[0]?.extensions?.stacktrace).toBeUndefined();
    expect(await commentCount(data.org.organizationId, data.task.taskId)).toBe(0);
  });

  test('validates blank and oversized bodies', async () => {
    const data = await fixture();
    const token = tokenFor(data.member.userId);

    const blank = await addComment(
      token,
      data.org.organizationId,
      data.task.taskId,
      '   '
    );
    expect(blank.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(blank.body.errors?.[0]?.message).toContain('cannot be empty');
    expect(blank.body.errors?.[0]?.extensions?.stacktrace).toBeUndefined();

    const tooLong = await addComment(
      token,
      data.org.organizationId,
      data.task.taskId,
      'a'.repeat(2001)
    );
    expect(tooLong.body.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    expect(tooLong.body.errors?.[0]?.message).toContain('2,000');
    expect(tooLong.body.errors?.[0]?.extensions?.stacktrace).toBeUndefined();

    const exact = await addComment(
      token,
      data.org.organizationId,
      data.task.taskId,
      'a'.repeat(2000)
    );
    expect(exact.body.errors).toBeUndefined();
  });

  test('trims the body before storing it', async () => {
    const data = await fixture();
    const response = await addComment(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.task.taskId,
      '  hello world  '
    );

    expect(response.body.errors).toBeUndefined();
    expect(await storedBody(response.body.data.addComment)).toBe('hello world');
  });

  test('requires authentication', async () => {
    const data = await fixture();
    const response = await graphqlRequest(server.url, null, COMMENTS_QUERY, {
      organizationId: data.org.organizationId,
      taskId: data.task.taskId
    });

    expect(response.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    expect(response.body.errors?.[0]?.extensions?.stacktrace).toBeUndefined();
  });

  test('excludes soft-deleted comments', async () => {
    const data = await fixture();
    const response = await addComment(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.task.taskId,
      'To be deleted'
    );
    await withAppContextCommitted(
      data.member.userId,
      data.org.organizationId,
      async (client) => {
        await client.query('UPDATE comments SET deleted_at = now() WHERE id = $1', [
          response.body.data.addComment
        ]);
      }
    );

    const commentsResult = await comments(
      tokenFor(data.member.userId),
      data.org.organizationId,
      data.task.taskId
    );
    expect(commentsResult.body.data.comments).toEqual([]);
  });
});
