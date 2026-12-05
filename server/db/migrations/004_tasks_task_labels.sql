CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  status_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  priority text NOT NULL DEFAULT 'medium',
  assignee_membership_id uuid,
  created_by_membership_id uuid,
  due_date date,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT tasks_title_not_blank CHECK (length(btrim(title)) > 0),
  CONSTRAINT tasks_priority_check CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  CONSTRAINT tasks_project_fk
    FOREIGN KEY (organization_id, project_id)
    REFERENCES projects (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT tasks_status_fk
    FOREIGN KEY (organization_id, project_id, status_id)
    REFERENCES task_statuses (organization_id, project_id, id)
    ON DELETE NO ACTION
    DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT tasks_assignee_fk
    FOREIGN KEY (organization_id, assignee_membership_id)
    REFERENCES memberships (organization_id, id)
    ON DELETE SET NULL (assignee_membership_id),
  CONSTRAINT tasks_created_by_fk
    FOREIGN KEY (organization_id, created_by_membership_id)
    REFERENCES memberships (organization_id, id)
    ON DELETE SET NULL (created_by_membership_id),
  CONSTRAINT tasks_org_id_key UNIQUE (organization_id, id)
);

CREATE INDEX tasks_project_status_created_idx
  ON tasks (organization_id, project_id, status_id, created_at, id);

CREATE INDEX tasks_assignee_due_date_idx
  ON tasks (organization_id, assignee_membership_id, due_date);

CREATE INDEX tasks_due_date_idx
  ON tasks (organization_id, due_date)
  WHERE due_date IS NOT NULL;

CREATE INDEX tasks_priority_idx ON tasks (organization_id, priority);

CREATE TABLE task_labels (
  task_id uuid NOT NULL,
  label_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, label_id),
  CONSTRAINT task_labels_task_fk
    FOREIGN KEY (organization_id, task_id)
    REFERENCES tasks (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT task_labels_label_fk
    FOREIGN KEY (organization_id, label_id)
    REFERENCES labels (organization_id, id)
    ON DELETE CASCADE
);

CREATE INDEX task_labels_label_idx ON task_labels (organization_id, label_id);

CREATE TRIGGER tasks_set_updated_at
BEFORE UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
