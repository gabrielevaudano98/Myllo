DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'myllo_app') THEN
        CREATE ROLE myllo_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'myllo_app'
          AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
    ) THEN
        RAISE EXCEPTION 'myllo_app must be a non-login role without elevated privileges';
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA myllo TO myllo_app;
GRANT SELECT ON myllo.workspaces, myllo.workspace_members TO myllo_app;

CREATE FUNCTION myllo.request_actor()
RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
    SELECT nullif(current_setting('myllo.user_id', true), '');
$$;

CREATE FUNCTION myllo.workspace_access(target uuid, write_required boolean)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
    SELECT target = nullif(current_setting('myllo.workspace_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM myllo.workspace_members AS membership
            WHERE membership.workspace_id = target
              AND membership.user_id = myllo.request_actor()
              AND (NOT write_required OR membership.role IN ('owner', 'editor'))
        );
$$;

REVOKE ALL ON FUNCTION myllo.request_actor(), myllo.workspace_access(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myllo.request_actor(), myllo.workspace_access(uuid, boolean) TO myllo_app;

ALTER TABLE myllo.workspace_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY memberships_read ON myllo.workspace_members FOR SELECT TO myllo_app
    USING (user_id = myllo.request_actor());

ALTER TABLE myllo.workspaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY workspaces_read ON myllo.workspaces FOR SELECT TO myllo_app
    USING (EXISTS (
        SELECT 1 FROM myllo.workspace_members AS membership
        WHERE membership.workspace_id = workspaces.id AND membership.user_id = myllo.request_actor()
    ));

DO $$
DECLARE
    relation text;
BEGIN
    FOREACH relation IN ARRAY ARRAY['contacts', 'sites', 'deals', 'price_entries', 'quotes', 'notes', 'attachments']
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON myllo.%I TO myllo_app', relation);
        EXECUTE format('ALTER TABLE myllo.%I ENABLE ROW LEVEL SECURITY', relation);
        EXECUTE format(
            'CREATE POLICY workspace_read ON myllo.%I FOR SELECT TO myllo_app USING (myllo.workspace_access(workspace_id, false))',
            relation
        );
        EXECUTE format(
            'CREATE POLICY workspace_write ON myllo.%I FOR ALL TO myllo_app USING (myllo.workspace_access(workspace_id, true)) WITH CHECK (myllo.workspace_access(workspace_id, true))',
            relation
        );
    END LOOP;
END;
$$;

GRANT SELECT, INSERT ON myllo.quote_revisions TO myllo_app;
ALTER TABLE myllo.quote_revisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY revisions_read ON myllo.quote_revisions FOR SELECT TO myllo_app
    USING (myllo.workspace_access(workspace_id, false));
CREATE POLICY revisions_insert ON myllo.quote_revisions FOR INSERT TO myllo_app
    WITH CHECK (myllo.workspace_access(workspace_id, true));
