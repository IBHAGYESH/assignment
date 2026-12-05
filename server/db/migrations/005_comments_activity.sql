CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  task_id uuid NOT NULL,
  author_membership_id uuid,
  body text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  deleted_at timestamptz(3),
  CONSTRAINT comments_body_not_blank CHECK (length(btrim(body)) > 0),
  CONSTRAINT comments_task_fk
    FOREIGN KEY (organization_id, task_id)
    REFERENCES tasks (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT comments_author_fk
    FOREIGN KEY (organization_id, author_membership_id)
    REFERENCES memberships (organization_id, id)
    ON DELETE SET NULL (author_membership_id),
  CONSTRAINT comments_org_id_key UNIQUE (organization_id, id)
);

CREATE INDEX comments_task_created_idx
  ON comments (organization_id, task_id, created_at, id);

CREATE INDEX comments_author_idx
  ON comments (organization_id, author_membership_id);

CREATE TABLE activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  task_id uuid NOT NULL,
  actor_membership_id uuid,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{"old": null, "new": null}'::jsonb,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT activity_events_type_check CHECK (
    event_type IN (
      'task_created',
      'task_updated',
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
  ),
  CONSTRAINT activity_events_payload_shape CHECK (
    jsonb_typeof(payload) = 'object'
    AND payload ? 'old'
    AND payload ? 'new'
  ),
  CONSTRAINT activity_events_task_fk
    FOREIGN KEY (organization_id, task_id)
    REFERENCES tasks (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT activity_events_actor_fk
    FOREIGN KEY (organization_id, actor_membership_id)
    REFERENCES memberships (organization_id, id)
    ON DELETE SET NULL (actor_membership_id),
  CONSTRAINT activity_events_org_id_key UNIQUE (organization_id, id)
);

CREATE INDEX activity_events_task_created_idx
  ON activity_events (organization_id, task_id, created_at, id);

CREATE TRIGGER comments_set_updated_at
BEFORE UPDATE ON comments
FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
