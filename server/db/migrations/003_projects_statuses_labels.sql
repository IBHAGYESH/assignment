CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  archived_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT projects_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT projects_org_id_key UNIQUE (organization_id, id)
);

CREATE INDEX projects_organization_id_idx ON projects (organization_id);

CREATE TABLE task_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT task_statuses_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT task_statuses_category_check CHECK (category IN ('backlog', 'active', 'completed', 'cancelled')),
  CONSTRAINT task_statuses_position_check CHECK (position >= 0),
  CONSTRAINT task_statuses_project_fk
    FOREIGN KEY (organization_id, project_id)
    REFERENCES projects (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT task_statuses_org_project_id_key UNIQUE (organization_id, project_id, id)
);

CREATE UNIQUE INDEX task_statuses_project_name_lower_key
  ON task_statuses (project_id, lower(name));

CREATE UNIQUE INDEX task_statuses_project_default_key
  ON task_statuses (project_id)
  WHERE is_default;

CREATE INDEX task_statuses_project_position_idx
  ON task_statuses (organization_id, project_id, position);

CREATE TABLE labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#808080',
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT labels_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT labels_color_format CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT labels_org_id_key UNIQUE (organization_id, id)
);

CREATE UNIQUE INDEX labels_org_name_lower_key
  ON labels (organization_id, lower(name));

CREATE INDEX labels_organization_id_idx ON labels (organization_id);

CREATE TRIGGER projects_set_updated_at
BEFORE UPDATE ON projects
FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TRIGGER task_statuses_set_updated_at
BEFORE UPDATE ON task_statuses
FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TRIGGER labels_set_updated_at
BEFORE UPDATE ON labels
FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
