import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, delay, http } from 'msw';
import { TaskBoardPage } from '../features/task-board/TaskBoardPage';
import { buildSummary, buildTasksPage, defaultTasks, statuses } from './mocks/fixtures';
import { GRAPHQL_URL, recordRequest, requestLog } from './mocks/handlers';
import { server } from './mocks/server';

const organizationId = 'org-1';
const projectId = 'project-1';

function renderBoard() {
  return renderWithApollo(
    <TaskBoardPage
      organizationId={organizationId}
      projectId={projectId}
      projectName="Website Launch"
    />
  );
}

import { renderWithApollo } from './render';

function tasksRequests() {
  return requestLog.filter((entry) => entry.operationName === 'Tasks');
}

function summaryRequests() {
  return requestLog.filter((entry) => entry.operationName === 'TaskSummary');
}

function lastTasksRequest() {
  return tasksRequests().at(-1);
}

async function readBody(request: Request) {
  return (await request.json()) as {
    operationName?: string;
    variables?: Record<string, unknown>;
  };
}

describe('TaskBoardPage', () => {
  test('shows loading then renders the project board', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});
        await delay(50);

        if (body.operationName === 'TaskSummary') {
          return HttpResponse.json({ data: { taskSummary: buildSummary() } });
        }

        return HttpResponse.json({
          data: { tasks: buildTasksPage(body.variables ?? {}) }
        });
      })
    );

    renderBoard();

    expect(screen.getByTestId('board-loading')).toBeInTheDocument();
    expect(await screen.findByText('Ship onboarding')).toBeInTheDocument();
    expect(screen.getByText('Website Launch')).toBeInTheDocument();
    expect(tasksRequests()).toHaveLength(1);
    expect(summaryRequests()).toHaveLength(1);
    expect(requestLog.at(0)?.authorization).toBe('Bearer test-token');
  });

  test('shows an error and retries both queries', async () => {
    let failing = true;

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (failing) {
          return HttpResponse.json({ errors: [{ message: 'Boom' }] });
        }

        if (body.operationName === 'TaskSummary') {
          return HttpResponse.json({ data: { taskSummary: buildSummary() } });
        }

        return HttpResponse.json({
          data: { tasks: buildTasksPage(body.variables ?? {}) }
        });
      })
    );

    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByText(/Unable to load the task board/i)).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Ship onboarding')).toBeInTheDocument();
    expect(tasksRequests().length).toBeGreaterThanOrEqual(2);
    expect(summaryRequests().length).toBeGreaterThanOrEqual(2);
  });

  test('renders columns in status position order and groups cards by status', async () => {
    renderBoard();

    expect(await screen.findByText('Ship onboarding')).toBeInTheDocument();
    const board = screen.getByTestId('task-board');
    const headings = within(board).getAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      'Todo',
      'In Progress',
      'Done'
    ]);

    expect(
      within(screen.getByTestId('column-status-todo')).getByText('Ship onboarding')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('column-status-doing')).getByText('Fix login regression')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('column-status-done')).getByText('Publish launch notes')
    ).toBeInTheDocument();
  });

  test('uses taskSummary for column totals, not the loaded card count', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);

        if (body.operationName === 'TaskSummary') {
          return HttpResponse.json({
            data: {
              taskSummary: buildSummary({
                countsByStatus: [
                  { status: statuses[0], count: 10 },
                  { status: statuses[1], count: 4 },
                  { status: statuses[2], count: 2 }
                ]
              })
            }
          });
        }

        return HttpResponse.json({
          data: { tasks: buildTasksPage(body.variables ?? {}) }
        });
      })
    );

    renderBoard();

    const todoColumn = await screen.findByTestId('column-status-todo');
    expect(within(todoColumn).getByText('10')).toBeInTheDocument();
    expect(within(todoColumn).getByText('Ship onboarding')).toBeInTheDocument();
  });

  test('renders task details including a removed assignee', async () => {
    renderBoard();

    const card = await screen.findByTestId('task-card-task-3');
    expect(within(card).getByText('Fix login regression')).toBeInTheDocument();
    expect(within(card).getByText('Urgent')).toBeInTheDocument();
    expect(within(card).getByText('Due 2026-01-02')).toBeInTheDocument();
    expect(within(card).getByText('Grace Hopper (removed)')).toBeInTheDocument();
  });

  test('applies the status filter server-side', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'In Progress' }));

    await waitFor(() =>
      expect(lastTasksRequest()?.variables.filter).toEqual({
        statusIds: ['status-doing']
      })
    );
    expect(lastTasksRequest()?.variables.after).toBeUndefined();
    expect(await screen.findByText('Fix login regression')).toBeInTheDocument();
    expect(screen.queryByText('Ship onboarding')).not.toBeInTheDocument();
  });

  test('applies assignee, priority, and due-date filters', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');

    await user.click(screen.getByRole('combobox', { name: 'Assignee' }));
    await user.click(await screen.findByRole('option', { name: 'Ada Lovelace' }));
    await waitFor(() =>
      expect(lastTasksRequest()?.variables.filter).toEqual({
        assigneeMembershipIds: ['member-1']
      })
    );

    await user.click(screen.getByRole('combobox', { name: 'Priority' }));
    await user.click(await screen.findByRole('option', { name: 'High' }));
    await waitFor(() =>
      expect(lastTasksRequest()?.variables.filter).toEqual({
        assigneeMembershipIds: ['member-1'],
        priorities: ['HIGH']
      })
    );

    fireEvent.change(screen.getByLabelText('Due from'), {
      target: { value: '2026-01-01' }
    });
    fireEvent.change(screen.getByLabelText('Due to'), {
      target: { value: '2026-01-12' }
    });

    await waitFor(() =>
      expect(lastTasksRequest()?.variables.filter).toEqual({
        assigneeMembershipIds: ['member-1'],
        priorities: ['HIGH'],
        dueDateFrom: '2026-01-01',
        dueDateTo: '2026-01-12'
      })
    );
  });

  test('stats stay project-wide when filters change', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');
    expect(summaryRequests()).toHaveLength(1);
    expect(screen.getByTestId('priority-chart')).toHaveAttribute(
      'aria-label',
      'Priority distribution: Low 1, Medium 1, High 2, Urgent 1'
    );

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'In Progress' }));
    await waitFor(() =>
      expect(lastTasksRequest()?.variables.filter).toEqual({
        statusIds: ['status-doing']
      })
    );

    expect(summaryRequests()).toHaveLength(1);
    expect(screen.getByTestId('summary-total')).toHaveTextContent('5');
    expect(screen.getByTestId('summary-overdue')).toHaveTextContent('2');
  });

  test('renders the empty project state', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);

        if (body.operationName === 'TaskSummary') {
          return HttpResponse.json({
            data: {
              taskSummary: buildSummary({
                totalCount: 0,
                overdueCount: 0,
                countsByStatus: statuses.map((status) => ({ status, count: 0 })),
                tasksPerAssignee: [],
                countsByPriority: buildSummary().countsByPriority.map((row) => ({
                  ...row,
                  count: 0
                }))
              })
            }
          });
        }

        return HttpResponse.json({ data: { tasks: buildTasksPage({}, []) } });
      })
    );

    renderBoard();

    expect(await screen.findByTestId('empty-project')).toBeInTheDocument();
    expect(screen.queryByTestId('task-board')).not.toBeInTheDocument();
  });

  test('renders filtered-empty state and clears filters', async () => {
    const user = userEvent.setup();

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (body.operationName === 'TaskSummary') {
          return HttpResponse.json({ data: { taskSummary: buildSummary() } });
        }

        return HttpResponse.json({ data: { tasks: buildTasksPage({}, []) } });
      })
    );

    renderBoard();
    const alert = await screen.findByTestId('empty-filtered');
    expect(alert).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(lastTasksRequest()?.variables.filter).toBeUndefined());
  });

  test('loads more tasks, appends unique cards, and hides Load more', async () => {
    let firstPage = true;

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (body.operationName === 'TaskSummary') {
          return HttpResponse.json({ data: { taskSummary: buildSummary() } });
        }

        const after = body.variables?.after;
        const nodes = after
          ? [defaultTasks[1], defaultTasks[2]]
          : [defaultTasks[0], defaultTasks[1]];
        const edges = nodes.map((node) => ({
          cursor: `cursor-${node.id}`,
          node
        }));

        firstPage = false;
        return HttpResponse.json({
          data: {
            tasks: {
              edges,
              pageInfo: {
                hasNextPage: Boolean(after) === false,
                endCursor: edges[edges.length - 1].cursor
              }
            }
          }
        });
      })
    );

    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Fix login regression')).toBeInTheDocument();
    expect(screen.getAllByText('Write release notes')).toHaveLength(1);
    expect(firstPage).toBe(false);
    expect(lastTasksRequest()?.variables.after).toBe('cursor-task-2');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  test('does not show Load more when hasNextPage is false', async () => {
    renderBoard();
    await screen.findByText('Ship onboarding');

    expect(
      screen.queryByRole('button', { name: 'Load more' })
    ).not.toBeInTheDocument();
  });
});
