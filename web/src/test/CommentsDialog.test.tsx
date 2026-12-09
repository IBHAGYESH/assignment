import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { CommentsDialog } from '../features/task-board/CommentsDialog';
import { buildComment, defaultTasks } from './mocks/fixtures';
import { GRAPHQL_URL, recordRequest, requestLog } from './mocks/handlers';
import { server } from './mocks/server';
import { renderWithApollo } from './render';

const task = defaultTasks[0];
const organizationId = 'org-1';

async function readBody(request: Request) {
  return (await request.json()) as {
    operationName?: string;
    variables?: Record<string, unknown>;
  };
}

function renderDialog(canComment = true) {
  return renderWithApollo(
    <CommentsDialog
      open
      task={task}
      organizationId={organizationId}
      canComment={canComment}
      onClose={() => undefined}
    />
  );
}

describe('CommentsDialog', () => {
  test('shows the empty state and disables empty submission', async () => {
    renderDialog();

    expect(await screen.findByText('No comments yet.')).toBeInTheDocument();
    expect(screen.getByLabelText('Comment')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add comment' })).toBeDisabled();
  });

  test('viewers can read comments but do not get a composer', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (body.operationName === 'Comments') {
          return HttpResponse.json({
            data: { comments: [buildComment({ body: 'Existing comment' })] }
          });
        }

        return HttpResponse.json({ data: {} });
      })
    );

    renderDialog(false);

    expect(await screen.findByText('Existing comment')).toBeInTheDocument();
    expect(screen.queryByLabelText('Comment')).not.toBeInTheDocument();
    expect(screen.getByTestId('comments-viewer-readonly')).toBeInTheDocument();
  });

  test('validates whitespace and the 2,000-character limit', async () => {
    renderDialog();

    await screen.findByText('No comments yet.');
    const field = screen.getByLabelText('Comment');

    fireEvent.change(field, { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Add comment' })).toBeDisabled();

    fireEvent.change(field, { target: { value: 'a'.repeat(2001) } });
    expect(screen.getByText('Comment must be 2,000 characters or fewer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add comment' })).toBeDisabled();

    fireEvent.change(field, { target: { value: 'a'.repeat(2000) } });
    expect(screen.getByRole('button', { name: 'Add comment' })).toBeEnabled();
  });

  test('sends trimmed variables, refetches comments, and shows the new comment', async () => {
    let comments = [] as ReturnType<typeof buildComment>[];

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (body.operationName === 'Comments') {
          return HttpResponse.json({ data: { comments } });
        }

        if (body.operationName === 'AddComment') {
          const input = (body.variables?.input ?? {}) as {
            taskId: string;
            body: string;
          };
          comments = [
            ...comments,
            buildComment({
              id: 'comment-new',
              body: input.body,
              createdAt: '2026-02-01T00:00:00.000Z'
            })
          ];
          return HttpResponse.json({ data: { addComment: 'comment-new' } });
        }

        return HttpResponse.json({ data: {} });
      })
    );

    const user = userEvent.setup();
    renderDialog();

    await screen.findByText('No comments yet.');
    await user.type(screen.getByLabelText('Comment'), '  hello world  ');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));

    await waitFor(() =>
      expect(
        requestLog.find((entry) => entry.operationName === 'AddComment')?.variables
      ).toEqual({
        input: {
          organizationId,
          taskId: task.id,
          body: 'hello world'
        }
      })
    );
    expect(await screen.findByText('hello world')).toBeInTheDocument();
    expect(
      requestLog.filter((entry) => entry.operationName === 'Comments').length
    ).toBeGreaterThanOrEqual(2);
  });

  test('keeps the body and shows an error when the mutation fails', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (body.operationName === 'Comments') {
          return HttpResponse.json({ data: { comments: [] } });
        }

        if (body.operationName === 'AddComment') {
          return HttpResponse.json({
            errors: [{ message: 'Comment service unavailable' }]
          });
        }

        return HttpResponse.json({ data: {} });
      })
    );

    const user = userEvent.setup();
    renderDialog();

    await screen.findByText('No comments yet.');
    const field = screen.getByLabelText('Comment');
    await user.type(field, 'keep this body');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));

    expect(await screen.findByText('Comment service unavailable')).toBeInTheDocument();
    expect(field).toHaveValue('keep this body');
    expect(screen.getByRole('button', { name: 'Add comment' })).toBeEnabled();
  });
});
