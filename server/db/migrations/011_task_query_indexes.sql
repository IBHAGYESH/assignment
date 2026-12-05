CREATE INDEX tasks_org_created_idx
  ON tasks (organization_id, created_at DESC, id DESC);

CREATE INDEX tasks_org_project_created_idx
  ON tasks (organization_id, project_id, created_at DESC, id DESC);
