# Frontend Decisions

The task board is a read-only Kanban for one project. Apollo Client owns server state. Filter state lives in React `useState` inside `TaskBoardPage`; there is no Redux, Zustand, or additional state library. This keeps the filter inputs and query variables close together while Apollo handles caching, loading, errors, and pagination.

Each column sends its own `taskColumn` query ordered by `(position, id)` and has its own Load more cursor. Columns come from `taskSummary.countsByStatus`, ordered by `status.position`, so zero-task statuses still appear. Column header totals come from `taskSummary`, not from the number of cards currently loaded. The existing `tasks` connection remains available for the Task 2.1 API but is no longer used by the board.

Filters are server-side. Status, assignee, priority, and due-date changes update the `tasks` variables and reset pagination. Assignee options come from `taskSummary.tasksPerAssignee`, including removed assignees. Statistics and column totals are project-wide and do not follow filters because `taskSummary` has no filter input. The UI labels them as project totals and states that filters affect task cards only.

Statistics show total tasks, overdue tasks, and a Recharts bar chart of priority distribution. Loading uses skeletons, errors show a Retry button that refetches both queries, and empty states distinguish an empty project from a filtered-empty result.

GraphQL types and typed document nodes are generated from the server schema with GraphQL Code Generator. Jest, React Testing Library, and MSW cover loading, errors, filters, grouping, statistics, empty states, and pagination. Organization, project, GraphQL URL, and token come from Vite environment variables; the token is generated with the backend dev-token script; `npm run dev:token` writes it to `web/.env`.


## Drag-and-drop

The board uses dnd-kit sortable columns. Drag is enabled only for owners, admins, and members, only when no filter is active, only when source and target columns are fully loaded, and only when no move is pending. Otherwise cards and drop targets are disabled with an explanation. A successful move calls `moveTask` and refetches active task columns and the summary; there is no optimistic card movement. A failed move keeps the board unchanged and shows a Retry move action. Pure drag resolution is separated into `resolveMove` so it can be tested without relying on jsdom drag simulation.


## Comments

Each task card opens a comments dialog that loads the task's comments and shows author, timestamp, and body. Viewers can read comments but do not receive a composer. Owners, admins, and members can submit a trimmed comment of up to 2,000 characters; the dialog shows validation, pending, and server errors without clearing the draft. `addComment` returns only the comment ID, so the dialog refetches the comments query after success rather than updating a comment cache entry.
