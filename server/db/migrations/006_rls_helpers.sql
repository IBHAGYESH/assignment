CREATE OR REPLACE FUNCTION app.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, app
AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.current_organization_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, app
AS $$
  SELECT NULLIF(current_setting('app.current_organization_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.is_org_member(
  p_organization_id uuid,
  p_roles text[] DEFAULT ARRAY['owner', 'admin', 'member', 'viewer']::text[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = app.current_user_id()
      AND m.removed_at IS NULL
      AND m.role = ANY (p_roles)
  )
$$;

CREATE OR REPLACE FUNCTION app.is_org_admin(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
  SELECT app.is_org_member(p_organization_id, ARRAY['owner', 'admin']::text[])
$$;

CREATE OR REPLACE FUNCTION app.is_org_owner(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
  SELECT app.is_org_member(p_organization_id, ARRAY['owner']::text[])
$$;

CREATE OR REPLACE FUNCTION app.current_membership_id(p_organization_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
  SELECT m.id
  FROM public.memberships m
  WHERE m.organization_id = p_organization_id
    AND m.user_id = app.current_user_id()
    AND m.removed_at IS NULL
  LIMIT 1
$$;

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
        AND target.removed_at IS NULL
        AND target.organization_id = app.current_organization_id()
        AND viewer.user_id = app.current_user_id()
        AND viewer.removed_at IS NULL
    )
$$;

CREATE OR REPLACE FUNCTION app.ensure_org_has_active_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
DECLARE
  v_organization_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_organization_id := OLD.organization_id;
  ELSE
    v_organization_id := NEW.organization_id;
  END IF;

  PERFORM 1
  FROM public.organizations
  WHERE id = v_organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships
    WHERE organization_id = v_organization_id
      AND role = 'owner'
      AND removed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'organization % must have at least one active owner', v_organization_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION app.enforce_owner_role_management()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
DECLARE
  v_organization_id uuid;
  v_has_active_members boolean;
BEGIN
  v_organization_id := NEW.organization_id;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role <> 'owner' THEN
      RETURN NEW;
    END IF;
  ELSE
    IF NEW.role <> 'owner' AND OLD.role <> 'owner' THEN
      RETURN NEW;
    END IF;
  END IF;

  IF app.is_org_owner(v_organization_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.memberships
      WHERE organization_id = v_organization_id
        AND removed_at IS NULL
    ) INTO v_has_active_members;

    IF NOT v_has_active_members THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'only an active owner may manage owner roles'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE OR REPLACE FUNCTION app.prevent_membership_identity_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'membership organization and user are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app.enforce_active_assignee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NEW.assignee_membership_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
    AND NEW.assignee_membership_id IS NOT DISTINCT FROM OLD.assignee_membership_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.memberships
    WHERE organization_id = NEW.organization_id
      AND id = NEW.assignee_membership_id
      AND removed_at IS NULL
  ) THEN
    RAISE EXCEPTION 'assignee must be an active member of the organization'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app.enforce_comment_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
DECLARE
  v_current_membership_id uuid;
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.task_id IS DISTINCT FROM OLD.task_id THEN
    RAISE EXCEPTION 'comment organization and task are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.author_membership_id IS DISTINCT FROM OLD.author_membership_id THEN
    IF NEW.author_membership_id IS NOT NULL
      OR EXISTS (
        SELECT 1
        FROM public.memberships
        WHERE id = OLD.author_membership_id
      ) THEN
      RAISE EXCEPTION 'comment author is immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.body IS NOT DISTINCT FROM OLD.body
      AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
      RETURN NEW;
    END IF;
  END IF;

  v_current_membership_id := app.current_membership_id(OLD.organization_id);

  IF v_current_membership_id IS NOT NULL
    AND v_current_membership_id = OLD.author_membership_id THEN
    RETURN NEW;
  END IF;

  IF app.is_org_admin(OLD.organization_id) THEN
    IF NEW.body IS DISTINCT FROM OLD.body OR NEW.deleted_at IS NULL THEN
      RAISE EXCEPTION 'owners and admins may only delete other users'' comments'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'not allowed to update comment'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE OR REPLACE FUNCTION app.prevent_activity_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.actor_membership_id IS NULL
      AND OLD.actor_membership_id IS NOT NULL
      AND NEW.id = OLD.id
      AND NEW.organization_id = OLD.organization_id
      AND NEW.task_id = OLD.task_id
      AND NEW.event_type = OLD.event_type
      AND NEW.payload = OLD.payload
      AND NEW.created_at = OLD.created_at
      AND NOT EXISTS (
        SELECT 1
        FROM public.memberships
        WHERE id = OLD.actor_membership_id
      ) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'activity_events is append-only'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.tasks
      WHERE id = OLD.task_id
        AND organization_id = OLD.organization_id
    ) THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'activity_events is append-only'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN OLD;
END;
$$;

CREATE CONSTRAINT TRIGGER memberships_require_active_owner
AFTER INSERT OR UPDATE OR DELETE ON memberships
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.ensure_org_has_active_owner();

CREATE TRIGGER memberships_owner_role_guard
BEFORE INSERT OR UPDATE ON memberships
FOR EACH ROW EXECUTE FUNCTION app.enforce_owner_role_management();

CREATE TRIGGER memberships_identity_guard
BEFORE UPDATE ON memberships
FOR EACH ROW EXECUTE FUNCTION app.prevent_membership_identity_change();

CREATE TRIGGER tasks_active_assignee
BEFORE INSERT OR UPDATE OF assignee_membership_id, organization_id ON tasks
FOR EACH ROW EXECUTE FUNCTION app.enforce_active_assignee();

CREATE TRIGGER comments_update_guard
BEFORE UPDATE ON comments
FOR EACH ROW EXECUTE FUNCTION app.enforce_comment_update();

CREATE TRIGGER activity_events_append_only
BEFORE UPDATE OR DELETE ON activity_events
FOR EACH ROW EXECUTE FUNCTION app.prevent_activity_mutation();
