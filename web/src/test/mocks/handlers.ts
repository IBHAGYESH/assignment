import { http, HttpResponse } from 'msw';
import { buildSummary, buildTasksPage } from './fixtures';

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

    return HttpResponse.json(
      { errors: [{ message: `Unhandled operation: ${operationName}` }] },
      { status: 200 }
    );
  })
];
