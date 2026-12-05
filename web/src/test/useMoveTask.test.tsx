import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, delay, http } from 'msw';
import { useQuery } from '@apollo/client/react';
import {
  TaskColumnDocument,
  TaskSummaryDocument
} from '../generated/graphql';
import { useMoveTask } from '../features/task-board/useMoveTask';
import {
  buildSummary,
  buildTaskColumnPage
} from './mocks/fixtures';
import { GRAPHQL_URL, recordRequest, requestLog } from './mocks/handlers';
import { server } from './mocks/server';
import { renderWithApollo } from './render';

const organizationId = 'org-1';
const projectId = 'project-1';

function Harness() {
  const move = useMoveTask({ organizationId });
  const column = useQuery(TaskColumnDocument, {
    variables: {
      organizationId,
      projectId,
      statusId: 'status-todo',
      first: 50
    }
  });
  const summary = useQuery(TaskSummaryDocument, {
    variables: { organizationId, projectId }
  });

  return (
    <div>
      {column.data ? <span>column ready</span> : null}
      {summary.data ? <span>summary ready</span> : null}
      <button
        onClick={() =>
          void move.execute({
            taskId: 'task-1',
            targetStatusId: 'status-doing',
            targetPosition: 0
          })
        }
      >
        Move
      </button>
      <button onClick={() => void move.retry()}>Retry</button>
      {move.loading ? <span>pending</span> : null}
      {move.error ? <span role="alert">{move.error}</span> : null}
    </div>
  );
}

function respond(request: Request, body: { operationName?: string; variables?: Record<string, unknown> }) {
  const operationName = body.operationName ?? '';
  recordRequest(request, operationName, body.variables ?? {});

  if (operationName === 'TaskSummary') {
    return HttpResponse.json({ data: { taskSummary: buildSummary() } });
  }
  if (operationName === 'TaskColumn') {
    return HttpResponse.json({
      data: {
        taskColumn: buildTaskColumnPage(body.variables ?? {})
      }
    });
  }
  if (operationName === 'MoveTask') {
    return HttpResponse.json({
      data: {
        moveTask: {
          task: {
            __typename: 'Task',
            id: 'task-1',
            title: 'Ship onboarding',
            description: null,
            priority: 'HIGH',
            dueDate: null,
            position: 0,
            createdAt: '2026-01-01T00:00:00.000Z',
            status: {
              __typename: 'TaskStatus',
              id: 'status-doing',
              name: 'In Progress',
              category: 'ACTIVE',
              position: 1
            },
            assignee: null
          }
        }
      }
    });
  }

  return HttpResponse.json(
    { errors: [{ message: `Unhandled operation: ${operationName}` }] },
    { status: 200 }
  );
}

async function readBody(request: Request) {
  return (await request.json()) as {
    operationName?: string;
    variables?: Record<string, unknown>;
  };
}

function operations(name: string) {
  return requestLog.filter((entry) => entry.operationName === name);
}

describe('useMoveTask', () => {
  test('sends the mutation variables and refetches column and summary', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        return respond(request, body);
      })
    );

    const user = userEvent.setup();
    renderWithApollo(<Harness />);
    await screen.findByText('column ready');
    await screen.findByText('summary ready');
    requestLog.length = 0;

    await user.click(screen.getByRole('button', { name: 'Move' }));

    await waitFor(() => expect(operations('MoveTask')).toHaveLength(1));
    expect(operations('MoveTask')[0].variables).toEqual({
      input: {
        organizationId,
        taskId: 'task-1',
        targetStatusId: 'status-doing',
        targetPosition: 0
      }
    });
    await waitFor(() => expect(operations('TaskColumn').length).toBeGreaterThan(0));
    await waitFor(() => expect(operations('TaskSummary').length).toBeGreaterThan(0));
  });

  test('shows pending state while the mutation is in flight', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        if (body.operationName === 'MoveTask') {
          await delay(100);
        }
        return respond(request, body);
      })
    );

    const user = userEvent.setup();
    renderWithApollo(<Harness />);
    await screen.findByText('column ready');

    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(screen.getByText('pending')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('pending')).not.toBeInTheDocument());
  });

  test('shows an error and retries the same move', async () => {
    let fail = true;

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        if (body.operationName === 'MoveTask' && fail) {
          recordRequest(request, 'MoveTask', body.variables ?? {});
          return HttpResponse.json({ errors: [{ message: 'Move failed' }] });
        }
        return respond(request, body);
      })
    );

    const user = userEvent.setup();
    renderWithApollo(<Harness />);
    await screen.findByText('column ready');

    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Move failed');

    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(operations('MoveTask').length).toBeGreaterThanOrEqual(2);
    await waitFor(() => expect(operations('TaskColumn').length).toBeGreaterThan(0));
  });
});
