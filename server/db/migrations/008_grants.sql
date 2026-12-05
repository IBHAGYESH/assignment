GRANT USAGE ON SCHEMA public TO app_user;
GRANT USAGE ON SCHEMA app TO app_user;

GRANT SELECT, INSERT, UPDATE, DELETE ON organizations TO app_user;
GRANT SELECT, UPDATE ON users TO app_user;
GRANT SELECT, INSERT, UPDATE ON memberships TO app_user;
GRANT SELECT, INSERT, UPDATE ON workspace_settings TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON projects TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON task_statuses TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON labels TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON tasks TO app_user;
GRANT SELECT, INSERT, DELETE ON task_labels TO app_user;
GRANT SELECT, INSERT, UPDATE ON comments TO app_user;
GRANT SELECT, INSERT ON activity_events TO app_user;

REVOKE ALL ON FUNCTION app.current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.current_organization_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.is_org_member(uuid, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.is_org_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.is_org_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.current_membership_id(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.shares_org_with_user(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app.current_user_id() TO app_user;
GRANT EXECUTE ON FUNCTION app.current_organization_id() TO app_user;
GRANT EXECUTE ON FUNCTION app.is_org_member(uuid, text[]) TO app_user;
GRANT EXECUTE ON FUNCTION app.is_org_admin(uuid) TO app_user;
GRANT EXECUTE ON FUNCTION app.is_org_owner(uuid) TO app_user;
GRANT EXECUTE ON FUNCTION app.current_membership_id(uuid) TO app_user;
GRANT EXECUTE ON FUNCTION app.shares_org_with_user(uuid) TO app_user;
