import {
  addMember,
  captureDatabaseError,
  createComment,
  createProject,
  createStatus,
  createTask,
  ensureMigrations,
  resetDatabase,
  seedOrganization,
  withAdmin,
  withAppContext,
  withAppContextCommitted
} from '../helpers/db';

beforeAll(ensureMigrations);
beforeEach(resetDatabase);

async function commentFixture() {
  const org = await seedOrganization('org');
  const owner = {
    userId: org.ownerUserId,
    membershipId: org.ownerMembershipId,
    role: 'owner' as const
  };
  const firstMember = await addMember(org.organizationId, 'member');
  const secondMember = await addMember(org.organizationId, 'member');
  const viewer = await addMember(org.organizationId, 'viewer');
  const project = await createProject(org.organizationId, 'Project');
  const status = await createStatus(org.organizationId, project.projectId);
  const task = await createTask(org.organizationId, project.projectId, status.statusId);
  const commentId = await createComment(
    org.organizationId,
    task.taskId,
    firstMember.membershipId,
    'Original'
  );

  return { org, owner, firstMember, secondMember, viewer, task, commentId };
}

describe('comment update rules', () => {
  test('lets members edit their own comments', async () => {
    const fixture = await commentFixture();

    await withAppContextCommitted(
      fixture.firstMember.userId,
      fixture.org.organizationId,
      async (client) => {
        const result = await client.query(
          'UPDATE comments SET body = $1 WHERE id = $2',
          ['Edited', fixture.commentId]
        );
        expect(result.rowCount).toBe(1);
      }
    );

    const comment = await withAdmin(async (client) =>
      client.query<{ body: string }>('SELECT body FROM comments WHERE id = $1', [
        fixture.commentId
      ])
    );
    expect(comment.rows[0].body).toBe('Edited');
  });

  test('does not let members edit another member comment', async () => {
    const fixture = await commentFixture();

    await withAppContext(
      fixture.secondMember.userId,
      fixture.org.organizationId,
      async (client) => {
        const result = await client.query(
          'UPDATE comments SET body = $1 WHERE id = $2',
          ['Hijacked', fixture.commentId]
        );
        expect(result.rowCount).toBe(0);
      }
    );

    const comment = await withAdmin(async (client) =>
      client.query<{ body: string }>('SELECT body FROM comments WHERE id = $1', [
        fixture.commentId
      ])
    );
    expect(comment.rows[0].body).toBe('Original');
  });

  test('lets owners soft-delete any comment but not edit its body', async () => {
    const fixture = await commentFixture();

    await withAppContextCommitted(
      fixture.owner.userId,
      fixture.org.organizationId,
      async (client) => {
        const result = await client.query(
          'UPDATE comments SET deleted_at = now() WHERE id = $1',
          [fixture.commentId]
        );
        expect(result.rowCount).toBe(1);
      }
    );

    const deleted = await withAdmin(async (client) =>
      client.query<{ body: string; deleted_at: Date | null }>(
        'SELECT body, deleted_at FROM comments WHERE id = $1',
        [fixture.commentId]
      )
    );
    expect(deleted.rows[0].body).toBe('Original');
    expect(deleted.rows[0].deleted_at).not.toBeNull();

    const editError = await captureDatabaseError(() =>
      withAppContext(fixture.owner.userId, fixture.org.organizationId, async (client) => {
        await client.query('UPDATE comments SET body = $1 WHERE id = $2', [
          'Owner edit',
          fixture.commentId
        ]);
      })
    );
    expect(editError.code).toBe('42501');
    expect(editError.message).toContain('may only delete');
  });

  test('does not let viewers update comments', async () => {
    const fixture = await commentFixture();

    await withAppContext(
      fixture.viewer.userId,
      fixture.org.organizationId,
      async (client) => {
        const result = await client.query(
          'UPDATE comments SET body = $1 WHERE id = $2',
          ['Viewer edit', fixture.commentId]
        );
        expect(result.rowCount).toBe(0);
      }
    );
  });

  test('keeps comment ownership and task immutable', async () => {
    const fixture = await commentFixture();
    const otherTask = await createTask(
      fixture.org.organizationId,
      (
        await withAdmin(async (client) =>
          client.query<{ project_id: string }>(
            'SELECT project_id FROM tasks WHERE id = $1',
            [fixture.task.taskId]
          )
        )
      ).rows[0].project_id,
      (
        await withAdmin(async (client) =>
          client.query<{ status_id: string }>(
            'SELECT status_id FROM tasks WHERE id = $1',
            [fixture.task.taskId]
          )
        )
      ).rows[0].status_id
    );

    const error = await captureDatabaseError(() =>
      withAppContextCommitted(
        fixture.firstMember.userId,
        fixture.org.organizationId,
        async (client) => {
          await client.query('UPDATE comments SET task_id = $1 WHERE id = $2', [
            otherTask.taskId,
            fixture.commentId
          ]);
        }
      )
    );

    expect(error.code).toBe('23514');
    expect(error.message).toContain('immutable');
  });
});
