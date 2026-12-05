CREATE INDEX tasks_project_assignee_idx
  ON tasks (organization_id, project_id, assignee_membership_id);

CREATE INDEX tasks_project_due_date_idx
  ON tasks (organization_id, project_id, due_date)
  WHERE due_date IS NOT NULL;
