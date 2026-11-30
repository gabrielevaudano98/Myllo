ALTER TABLE myllo.workspaces
    ADD COLUMN business_email text NOT NULL DEFAULT '' CHECK (length(business_email) <= 254),
    ADD COLUMN business_phone text NOT NULL DEFAULT '' CHECK (length(business_phone) <= 60),
    ADD COLUMN business_address text NOT NULL DEFAULT '' CHECK (length(business_address) <= 250),
    ADD COLUMN tax_number text NOT NULL DEFAULT '' CHECK (length(tax_number) <= 32),
    ADD COLUMN profile_version integer NOT NULL DEFAULT 1 CHECK (profile_version > 0);

GRANT UPDATE (name, business_email, business_phone, business_address, tax_number, profile_version)
    ON myllo.workspaces TO myllo_app;

CREATE POLICY workspaces_update_profile ON myllo.workspaces FOR UPDATE TO myllo_app
    USING (
        id = nullif(current_setting('myllo.workspace_id', true), '')::uuid
        AND EXISTS (
            SELECT 1 FROM myllo.workspace_members AS membership
            WHERE membership.workspace_id = workspaces.id
              AND membership.user_id = myllo.request_actor()
              AND membership.role = 'owner'
        )
    );

CREATE FUNCTION myllo.create_first_workspace(activity_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    actor text := myllo.request_actor();
    workspace uuid;
BEGIN
    IF actor IS NULL OR btrim(actor) = '' THEN
        RAISE EXCEPTION 'Missing authenticated actor' USING ERRCODE = '42501';
    END IF;
    IF activity_name IS NULL OR btrim(activity_name) = '' OR length(activity_name) > 160 THEN
        RAISE EXCEPTION 'Invalid activity name' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(actor), 9583);
    IF EXISTS (SELECT 1 FROM myllo.workspace_members WHERE user_id = actor) THEN
        RETURN NULL;
    END IF;

    INSERT INTO myllo.workspaces (name) VALUES (btrim(activity_name)) RETURNING id INTO workspace;
    INSERT INTO myllo.workspace_members (workspace_id, user_id, role) VALUES (workspace, actor, 'owner');
    RETURN workspace;
END;
$$;

REVOKE ALL ON FUNCTION myllo.create_first_workspace(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myllo.create_first_workspace(text) TO myllo_app;
