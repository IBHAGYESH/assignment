import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, delay, http } from 'msw';
import { TaskBoardPage } from '../features/task-board/TaskBoardPage';
import {
  buildCurrentMembership,
  buildSummary,
  buildTaskColumnPage,
  buildTasksPage,
  defaultTasks,
  statuses
} from './mocks/fixtures';
import { GRAPHQL_URL, recordRequest, requestLog } from './mocks/handlers';
import { server } from './mocks/server';
import { renderWithApollo } from './render';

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

function requests(operationName: string) {
  return requestLog.filter((entry) => entry.operationName === operationName);
}

function lastColumnRequest() {
  return requests('TaskColumn').at(-1);
}

async function readBody(request: Request) {
  return (await request.json()) as {
    operationName?: string;
    variables?: Record<string, unknown>;
  };
}

function respondWithBody(
  request: Request,
  body: { operationName?: string; variables?: Record<string, unknown> },
  options: {
    summary?: ReturnType<typeof buildSummary>;
    role?: 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
    column?: (variables: Record<string, unknown>) => ReturnType<typeof buildTaskColumnPage>;
  } = {}
) {
  const operationName = body.operationName ?? '';
  const variables = body.variables ?? {};
  recordRequest(request, operationName, variables);

  if (operationName === 'TaskSummary') {
    return HttpResponse.json({
      data: { taskSummary: options.summary ?? buildSummary() }
    });
  }

  if (operationName === 'CurrentMembership') {
    return HttpResponse.json({
      data: { currentMembership: buildCurrentMembership(options.role ?? 'OWNER') }
    });
  }

  if (operationName === 'TaskColumn') {
    return HttpResponse.json({
      data: {
        taskColumn: options.column
          ? options.column(variables)
          : buildTaskColumnPage(variables)
      }
    });
  }

  if (operationName === 'Tasks') {
    return HttpResponse.json({ data: { tasks: buildTasksPage(variables) } });
  }

  return HttpResponse.json(
    { errors: [{ message: `Unhandled operation: ${operationName}` }] },
    { status: 200 }
  );
}

async function respond(
  request: Request,
  options: Parameters<typeof respondWithBody>[2] = {}
) {
  const body = await readBody(request);
  return respondWithBody(request, body, options);
}

describe('TaskBoardPage', () => {
  test('shows loading then renders the project board from per-column queries', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        await delay(50);
        return respond(request);
      })
    );

    renderBoard();

    expect(screen.getByTestId('board-loading')).toBeInTheDocument();
    expect(await screen.findByText('Ship onboarding')).toBeInTheDocument();
    expect(screen.getByText('Website Launch')).toBeInTheDocument();
    expect(requests('TaskSummary')).toHaveLength(1);
    expect(requests('CurrentMembership')).toHaveLength(1);
    expect(requests('TaskColumn')).toHaveLength(3);
    expect(requestLog.at(0)?.authorization).toBe('Bearer test-token');
  });

  test('shows an error and retries the board queries', async () => {
    let failing = true;

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        recordRequest(request, body.operationName ?? '', body.variables ?? {});

        if (failing) {
          return HttpResponse.json({ errors: [{ message: 'Boom' }] });
        }

        return respondWithBody(request, body);
      })
    );

    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByText(/Unable to load the task board/i)).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Ship onboarding')).toBeInTheDocument();
    expect(requests('TaskSummary').length).toBeGreaterThanOrEqual(2);
    expect(requests('CurrentMembership').length).toBeGreaterThanOrEqual(2);
  });

  test('renders columns in status order and groups cards correctly', async () => {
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

  test('uses taskSummary for column totals', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) =>
        respond(request, {
          summary: buildSummary({
            countsByStatus: [
              { status: statuses[0], count: 10 },
              { status: statuses[1], count: 4 },
              { status: statuses[2], count: 2 }
            ]
          })
        })
      )
    );

    renderBoard();

    const todoColumn = await screen.findByTestId('column-status-todo');
    expect(within(todoColumn).getByText('10')).toBeInTheDocument();
    expect(within(todoColumn).getByText('Ship onboarding')).toBeInTheDocument();
  });

  test('renders task details, including a removed assignee', async () => {
    renderBoard();

    const card = await screen.findByTestId('task-card-task-3');
    expect(within(card).getByText('Fix login regression')).toBeInTheDocument();
    expect(within(card).getByText('Urgent')).toBeInTheDocument();
    expect(within(card).getByText('Due 2026-01-02')).toBeInTheDocument();
    expect(within(card).getByText('Grace Hopper (removed)')).toBeInTheDocument();
  });

  test('status filter sends the right column variables and resets pagination', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'In Progress' }));

    await waitFor(() => {
      const request = requests('TaskColumn')
        .filter((entry) => entry.variables.statusId === 'status-doing')
        .at(-1);
      expect(request?.variables.filter).toEqual({
        statusIds: ['status-doing']
      });
      expect(request?.variables.after).toBeUndefined();
    });
    expect(await screen.findByText('Fix login regression')).toBeInTheDocument();
    expect(screen.queryByText('Ship onboarding')).not.toBeInTheDocument();
    expect(screen.getByTestId('drag-disabled-filters')).toBeInTheDocument();
  });

  test('assignee, priority, and due-date filters send column variables', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');

    await user.click(screen.getByRole('combobox', { name: 'Assignee' }));
    await user.click(await screen.findByRole('option', { name: 'Ada Lovelace' }));
    await waitFor(() =>
      expect(
        requests('TaskColumn').some(
          (entry) =>
            (entry.variables.filter as { assigneeMembershipIds?: string[] })
              ?.assigneeMembershipIds?.[0] === 'member-1'
        )
      ).toBe(true)
    );

    await user.click(screen.getByRole('combobox', { name: 'Priority' }));
    await user.click(await screen.findByRole('option', { name: 'High' }));
    await waitFor(() =>
      expect(
        requests('TaskColumn').some(
          (entry) =>
            (entry.variables.filter as { priorities?: string[] })?.priorities?.[0] ===
            'HIGH'
        )
      ).toBe(true)
    );

    fireEvent.change(screen.getByLabelText('Due from'), {
      target: { value: '2026-01-01' }
    });
    fireEvent.change(screen.getByLabelText('Due to'), {
      target: { value: '2026-01-12' }
    });

    await waitFor(() =>
      expect(
        requests('TaskColumn').some((entry) => {
          const filter = entry.variables.filter as {
            dueDateFrom?: string;
            dueDateTo?: string;
          };
          return filter?.dueDateFrom === '2026-01-01' && filter?.dueDateTo === '2026-01-12';
        })
      ).toBe(true)
    );
    expect(lastColumnRequest()?.variables.after).toBeUndefined();
  });

  test('stats stay project-wide when filters change', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');
    expect(requests('TaskSummary')).toHaveLength(1);
    expect(screen.getByTestId('priority-chart')).toHaveAttribute(
      'aria-label',
      'Priority distribution: Low 1, Medium 1, High 2, Urgent 1'
    );

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'In Progress' }));
    await waitFor(() =>
      expect(
        requests('TaskColumn').some(
          (entry) => entry.variables.statusId === 'status-doing'
        )
      ).toBe(true)
    );

    expect(requests('TaskSummary')).toHaveLength(1);
    expect(screen.getByTestId('summary-total')).toHaveTextContent('5');
    expect(screen.getByTestId('summary-overdue')).toHaveTextContent('2');
  });

  test('renders the empty project state', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) =>
        respond(request, {
          summary: buildSummary({
            totalCount: 0,
            overdueCount: 0,
            countsByStatus: statuses.map((status) => ({ status, count: 0 })),
            tasksPerAssignee: [],
            countsByPriority: buildSummary().countsByPriority.map((row) => ({
              ...row,
              count: 0
            }))
          })
        })
      )
    );

    renderBoard();

    expect(await screen.findByTestId('empty-project')).toBeInTheDocument();
    expect(screen.queryByTestId('task-board')).not.toBeInTheDocument();
  });

  test('shows filtered-empty column state and clears filters', async () => {
    const user = userEvent.setup();

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) =>
        respond(request, {
          column: () => buildTaskColumnPage({}, [])
        })
      )
    );

    renderBoard();
    await screen.findByTestId('task-board');
    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'In Progress' }));

    expect(await screen.findAllByText('No tasks match filters')).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() =>
      expect(
        requests('TaskColumn').some((entry) => entry.variables.filter === undefined)
      ).toBe(true)
    );
  });

  test('loads more within a column, appends unique cards, and hides Load more', async () => {
    let firstPage = true;

    server.use(
      http.post(GRAPHQL_URL, async ({ request }) => {
        const body = await readBody(request);
        const operationName = body.operationName ?? '';
        const variables = body.variables ?? {};
        recordRequest(request, operationName, variables);

        if (operationName === 'TaskSummary') {
          return HttpResponse.json({ data: { taskSummary: buildSummary() } });
        }
        if (operationName === 'CurrentMembership') {
          return HttpResponse.json({
            data: { currentMembership: buildCurrentMembership() }
          });
        }
        if (operationName !== 'TaskColumn') {
          return HttpResponse.json(
            { errors: [{ message: `Unhandled operation: ${operationName}` }] },
            { status: 200 }
          );
        }

        if (variables.statusId !== 'status-todo') {
          return HttpResponse.json({
            data: { taskColumn: buildTaskColumnPage({ statusId: variables.statusId }, []) }
          });
        }

        const after = variables.after;
        const nodes = after
          ? [defaultTasks[1], defaultTasks[4]]
          : [defaultTasks[0], defaultTasks[1]];
        const edges = nodes.map((node) => ({
          cursor: `cursor-${node.id}`,
          node
        }));
        firstPage = false;

        return HttpResponse.json({
          data: {
            taskColumn: {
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
    const todoColumn = screen.getByTestId('column-status-todo');
    expect(within(todoColumn).getByRole('button', { name: 'Load more' })).toBeInTheDocument();

    await user.click(within(todoColumn).getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Plan Q3 roadmap')).toBeInTheDocument();
    expect(screen.getAllByText('Write release notes')).toHaveLength(1);
    expect(firstPage).toBe(false);
    expect(
      requests('TaskColumn')
        .filter((entry) => entry.variables.statusId === 'status-todo')
        .at(-1)?.variables.after
    ).toBe('cursor-task-2');
    expect(
      within(todoColumn).queryByRole('button', { name: 'Load more' })
    ).not.toBeInTheDocument();
  });


  test('opens the comments dialog from a task card', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText('Ship onboarding');

    await user.click(
      screen.getAllByRole('button', { name: /View comments for/ })[0]
    );

    expect(await screen.findByText('No comments yet.')).toBeInTheDocument();
    expect(screen.getByLabelText('Comment')).toBeInTheDocument();
  });

  test('viewer role disables drag controls', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) =>
        respond(request, { role: 'VIEWER' })
      )
    );

    renderBoard();
    await screen.findByText('Ship onboarding');

    expect(screen.getByTestId('viewer-readonly')).toBeInTheDocument();
    const handles = screen.getAllByRole('button', { name: /Reorder/ });
    expect(handles.length).toBeGreaterThan(0);
    for (const handle of handles) {
      expect(handle).toBeDisabled();
    }
  });

  test('partially loaded columns disable drag and show a load hint', async () => {
    server.use(
      http.post(GRAPHQL_URL, async ({ request }) =>
        respond(request, {
          column: (variables) => {
            if (variables.statusId !== 'status-todo') {
              return buildTaskColumnPage(variables);
            }

            const page = buildTaskColumnPage(variables);
            return {
              ...page,
              pageInfo: { ...page.pageInfo, hasNextPage: true }
            };
          }
        })
      )
    );

    renderBoard();
    await screen.findByText('Ship onboarding');

    expect(
      screen.getByText('Load all tasks to reorder this column.')
    ).toBeInTheDocument();
    const todoColumn = screen.getByTestId('column-status-todo');
    for (const handle of within(todoColumn).getAllByRole('button', {
      name: /Reorder/
    })) {
      expect(handle).toBeDisabled();
    }
  });
});
