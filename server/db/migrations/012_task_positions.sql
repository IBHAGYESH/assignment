ALTER TABLE tasks ADD COLUMN position integer;

WITH ranked AS (
  SELECT
    id,
    (
      row_number() OVER (
        PARTITION BY organization_id, project_id, status_id
        ORDER BY created_at DESC, id DESC
      ) - 1
    )::integer AS new_position
  FROM tasks
)
UPDATE tasks t
SET position = ranked.new_position
FROM ranked
WHERE t.id = ranked.id;

ALTER TABLE tasks ALTER COLUMN position SET NOT NULL;

ALTER TABLE tasks
  ADD CONSTRAINT tasks_position_nonnegative CHECK (position >= 0);

ALTER TABLE tasks
  ADD CONSTRAINT tasks_org_project_status_position_key
  UNIQUE (organization_id, project_id, status_id, position)
  DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX tasks_project_status_position_idx
  ON tasks (organization_id, project_id, status_id, position, id);


CREATE OR REPLACE FUNCTION app.assign_task_position()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.position IS NULL THEN
    SELECT COALESCE(MAX(position) + 1, 0)
    INTO NEW.position
    FROM tasks
    WHERE organization_id = NEW.organization_id
      AND project_id = NEW.project_id
      AND status_id = NEW.status_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER tasks_assign_position
BEFORE INSERT ON tasks
FOR EACH ROW EXECUTE FUNCTION app.assign_task_position();

ALTER TABLE activity_events DROP CONSTRAINT activity_events_type_check;

ALTER TABLE activity_events
  ADD CONSTRAINT activity_events_type_check CHECK (
    event_type IN (
      'task_created',
      'task_updated',
      'task_reordered',
      'task_status_changed',
      'task_assignee_changed',
      'task_priority_changed',
      'task_due_date_changed',
      'task_label_added',
      'task_label_removed',
      'comment_created',
      'comment_updated',
      'comment_deleted'
    )
  );
