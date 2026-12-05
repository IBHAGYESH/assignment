ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY organizations_select ON organizations
FOR SELECT
USING (
  id = app.current_organization_id()
  AND app.is_org_member(id)
);

CREATE POLICY organizations_insert ON organizations
FOR INSERT
WITH CHECK (app.current_user_id() IS NOT NULL);

CREATE POLICY organizations_update ON organizations
FOR UPDATE
USING (app.is_org_admin(id))
WITH CHECK (app.is_org_admin(id));

CREATE POLICY organizations_delete ON organizations
FOR DELETE
USING (app.is_org_owner(id));

CREATE POLICY users_select ON users
FOR SELECT
USING (id = app.current_user_id() OR app.shares_org_with_user(id));

CREATE POLICY users_update ON users
FOR UPDATE
USING (id = app.current_user_id())
WITH CHECK (id = app.current_user_id());

CREATE POLICY memberships_select ON memberships
FOR SELECT
USING (
  (user_id = app.current_user_id() AND removed_at IS NULL)
  OR (
    organization_id = app.current_organization_id()
    AND app.is_org_admin(organization_id)
  )
);

CREATE POLICY memberships_insert ON memberships
FOR INSERT
WITH CHECK (
  (
    user_id = app.current_user_id()
    AND organization_id = app.current_organization_id()
  )
  OR (
    organization_id = app.current_organization_id()
    AND app.is_org_admin(organization_id)
  )
);

CREATE POLICY memberships_update ON memberships
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
)
WITH CHECK (organization_id = app.current_organization_id());

CREATE POLICY workspace_settings_select ON workspace_settings
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY workspace_settings_insert ON workspace_settings
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY workspace_settings_update ON workspace_settings
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
)
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY projects_select ON projects
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY projects_insert ON projects
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY projects_update ON projects
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
)
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY projects_delete ON projects
FOR DELETE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY task_statuses_select ON task_statuses
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY task_statuses_insert ON task_statuses
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY task_statuses_update ON task_statuses
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
)
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY task_statuses_delete ON task_statuses
FOR DELETE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY labels_select ON labels
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY labels_insert ON labels
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY labels_update ON labels
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
)
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY labels_delete ON labels
FOR DELETE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY tasks_select ON tasks
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY tasks_insert ON tasks
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
);

CREATE POLICY tasks_update ON tasks
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
)
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
);

CREATE POLICY tasks_delete ON tasks
FOR DELETE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
);

CREATE POLICY task_labels_select ON task_labels
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY task_labels_insert ON task_labels
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
);

CREATE POLICY task_labels_delete ON task_labels
FOR DELETE
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
);

CREATE POLICY comments_select ON comments
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY comments_insert ON comments
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
  AND author_membership_id = app.current_membership_id(organization_id)
);

CREATE POLICY comments_update ON comments
FOR UPDATE
USING (
  organization_id = app.current_organization_id()
  AND (
    app.is_org_admin(organization_id)
    OR (
      author_membership_id = app.current_membership_id(organization_id)
      AND app.is_org_member(organization_id, ARRAY['member']::text[])
    )
  )
)
WITH CHECK (
  organization_id = app.current_organization_id()
  AND (
    app.is_org_admin(organization_id)
    OR author_membership_id = app.current_membership_id(organization_id)
  )
);

CREATE POLICY activity_events_select ON activity_events
FOR SELECT
USING (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id)
);

CREATE POLICY activity_events_insert ON activity_events
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_member(organization_id, ARRAY['owner', 'admin', 'member']::text[])
  AND actor_membership_id = app.current_membership_id(organization_id)
);
