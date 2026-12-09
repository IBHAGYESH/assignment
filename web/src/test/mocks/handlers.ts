import { http, HttpResponse } from 'msw';
import {
  buildComment,
  buildCurrentMembership,
  buildSummary,
  buildTaskColumnPage,
  buildTasksPage,
  defaultTasks
} from './fixtures';

export const GRAPHQL_URL = 'http://localhost:4000/';

export interface GraphQLRequestLogEntry {
  operationName: string;
  variables: Record<string, unknown>;
  authorization: string | null;
}

export const requestLog: GraphQLRequestLogEntry[] = [];

export function resetRequestLog(): void {
  requestLog.length = 0;
}

export function recordRequest(
  request: Request,
  operationName: string,
  variables: Record<string, unknown>
): void {
  requestLog.push({
    operationName,
    variables,
    authorization: request.headers.get('authorization')
  });
}

export const handlers = [
  http.post(GRAPHQL_URL, async ({ request }) => {
    const body = (await request.json()) as {
      operationName?: string;
      variables?: Record<string, unknown>;
    };
    const operationName = body.operationName ?? '';
    const variables = body.variables ?? {};

    recordRequest(request, operationName, variables);

    if (operationName === 'TaskSummary') {
      return HttpResponse.json({ data: { taskSummary: buildSummary() } });
    }

    if (operationName === 'Tasks') {
      return HttpResponse.json({ data: { tasks: buildTasksPage(variables) } });
    }

    if (operationName === 'TaskColumn') {
      return HttpResponse.json({
        data: { taskColumn: buildTaskColumnPage(variables) }
      });
    }

    if (operationName === 'CurrentMembership') {
      return HttpResponse.json({
        data: { currentMembership: buildCurrentMembership() }
      });
    }

    if (operationName === 'Comments') {
      return HttpResponse.json({ data: { comments: [] } });
    }

    if (operationName === 'AddComment') {
      return HttpResponse.json({
        data: { addComment: buildComment().id }
      });
    }

    if (operationName === 'MoveTask') {
      const input = (variables.input ?? {}) as {
        taskId?: string;
        targetStatusId?: string;
        targetPosition?: number;
      };
      const task = defaultTasks.find((row) => row.id === input.taskId) ?? defaultTasks[0];
      const status =
        task.status.id === input.targetStatusId
          ? task.status
          : {
              ...task.status,
              id: input.targetStatusId ?? task.status.id
            };

      return HttpResponse.json({
        data: {
          moveTask: {
            task: {
              ...task,
              status,
              position: input.targetPosition ?? task.position
            }
          }
        }
      });
    }

    return HttpResponse.json(
      { errors: [{ message: `Unhandled operation: ${operationName}` }] },
      { status: 200 }
    );
  })
];
