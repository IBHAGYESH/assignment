# Frontend Decisions

The task board is a read-only Kanban for one project. Apollo Client owns server state. Filter state lives in React `useState` inside `TaskBoardPage`; there is no Redux, Zustand, or additional state library. This keeps the filter inputs and query variables close together while Apollo handles caching, loading, errors, and pagination.

The page sends one `tasks` connection query and groups its edges by `task.status.id` for rendering. Columns come from `taskSummary.countsByStatus`, ordered by `status.position`, so zero-task statuses still appear. Column header totals come from `taskSummary`, not from the number of cards currently loaded. “Load more” uses the same query with the page cursor and appends deduplicated edges.

Filters are server-side. Status, assignee, priority, and due-date changes update the `tasks` variables and reset pagination. Assignee options come from `taskSummary.tasksPerAssignee`, including removed assignees. Statistics and column totals are project-wide and do not follow filters because `taskSummary` has no filter input. The UI labels them as project totals and states that filters affect task cards only.

Statistics show total tasks, overdue tasks, and a Recharts bar chart of priority distribution. Loading uses skeletons, errors show a Retry button that refetches both queries, and empty states distinguish an empty project from a filtered-empty result.

GraphQL types and typed document nodes are generated from the server schema with GraphQL Code Generator. Jest, React Testing Library, and MSW cover loading, errors, filters, grouping, statistics, empty states, and pagination. Organization, project, GraphQL URL, and token come from Vite environment variables; the token is generated with the backend dev-token script; `npm run dev:token` writes it to `web/.env`.
