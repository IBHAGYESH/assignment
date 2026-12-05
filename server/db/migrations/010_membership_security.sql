DROP POLICY IF EXISTS organizations_insert ON organizations;
DROP POLICY IF EXISTS memberships_insert ON memberships;
DROP POLICY IF EXISTS memberships_select ON memberships;

CREATE POLICY memberships_insert ON memberships
FOR INSERT
WITH CHECK (
  organization_id = app.current_organization_id()
  AND app.is_org_admin(organization_id)
);

CREATE POLICY memberships_select ON memberships
FOR SELECT
USING (
  (user_id = app.current_user_id() AND removed_at IS NULL)
  OR (
    organization_id = app.current_organization_id()
    AND app.is_org_member(organization_id)
  )
);

CREATE OR REPLACE FUNCTION app.shares_org_with_user(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
  SELECT
    p_user_id = app.current_user_id()
    OR EXISTS (
      SELECT 1
      FROM public.memberships target
      JOIN public.memberships viewer
        ON viewer.organization_id = target.organization_id
      WHERE target.user_id = p_user_id
        AND target.organization_id = app.current_organization_id()
        AND viewer.user_id = app.current_user_id()
        AND viewer.removed_at IS NULL
    )
$$;

CREATE OR REPLACE FUNCTION app.bootstrap_organization(p_name text, p_slug text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
DECLARE
  v_user_id uuid := app.current_user_id();
  v_organization_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.organizations (name, slug)
  VALUES (p_name, p_slug)
  RETURNING id INTO v_organization_id;

  INSERT INTO public.memberships (organization_id, user_id, role)
  VALUES (v_organization_id, v_user_id, 'owner');

  RETURN v_organization_id;
END;
$$;

REVOKE ALL ON FUNCTION app.shares_org_with_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.bootstrap_organization(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app.shares_org_with_user(uuid) TO app_user;
GRANT EXECUTE ON FUNCTION app.bootstrap_organization(text, text) TO app_user;
