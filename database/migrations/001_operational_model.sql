CREATE SCHEMA myllo;
REVOKE ALL ON SCHEMA myllo FROM PUBLIC;

CREATE TABLE myllo.workspaces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE myllo.workspace_members (
    workspace_id uuid NOT NULL REFERENCES myllo.workspaces (id),
    user_id text NOT NULL CHECK (btrim(user_id) <> ''),
    role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_by_user ON myllo.workspace_members (user_id, workspace_id);

CREATE TABLE myllo.contacts (
    workspace_id uuid NOT NULL REFERENCES myllo.workspaces (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    email text,
    phone text,
    PRIMARY KEY (workspace_id, id)
);

CREATE TABLE myllo.sites (
    workspace_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    contact_id uuid NOT NULL,
    name text NOT NULL CHECK (btrim(name) <> ''),
    address text,
    PRIMARY KEY (workspace_id, id),
    UNIQUE (workspace_id, contact_id, id),
    FOREIGN KEY (workspace_id, contact_id) REFERENCES myllo.contacts (workspace_id, id)
);

CREATE TABLE myllo.deals (
    workspace_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    contact_id uuid NOT NULL,
    site_id uuid,
    title text NOT NULL CHECK (btrim(title) <> ''),
    stage_key text NOT NULL DEFAULT 'new' CHECK (btrim(stage_key) <> ''),
    PRIMARY KEY (workspace_id, id),
    UNIQUE (workspace_id, contact_id, id),
    FOREIGN KEY (workspace_id, contact_id) REFERENCES myllo.contacts (workspace_id, id),
    FOREIGN KEY (workspace_id, contact_id, site_id) REFERENCES myllo.sites (workspace_id, contact_id, id)
);

CREATE TABLE myllo.price_entries (
    workspace_id uuid NOT NULL REFERENCES myllo.workspaces (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    category text NOT NULL CHECK (btrim(category) <> ''),
    unit text NOT NULL CHECK (unit IN ('m²', 'm', 'pz', 'corpo')),
    rate_cents integer CHECK (rate_cents BETWEEN 0 AND 99999999),
    PRIMARY KEY (workspace_id, id)
);

CREATE TABLE myllo.quotes (
    workspace_id uuid NOT NULL REFERENCES myllo.workspaces (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    contact_id uuid,
    site_id uuid,
    deal_id uuid,
    title text NOT NULL DEFAULT '',
    kind text NOT NULL CHECK (kind IN ('misura', 'corpo')),
    draft_payload jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(draft_payload) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, id),
    CHECK (contact_id IS NOT NULL OR (site_id IS NULL AND deal_id IS NULL)),
    FOREIGN KEY (workspace_id, contact_id) REFERENCES myllo.contacts (workspace_id, id),
    FOREIGN KEY (workspace_id, contact_id, site_id) REFERENCES myllo.sites (workspace_id, contact_id, id),
    FOREIGN KEY (workspace_id, contact_id, deal_id) REFERENCES myllo.deals (workspace_id, contact_id, id)
);
CREATE INDEX quotes_by_contact ON myllo.quotes (workspace_id, contact_id);
CREATE INDEX quotes_by_site ON myllo.quotes (workspace_id, site_id);
CREATE INDEX quotes_by_deal ON myllo.quotes (workspace_id, deal_id);

CREATE TABLE myllo.quote_revisions (
    workspace_id uuid NOT NULL,
    quote_id uuid NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    document jsonb NOT NULL,
    total_cents bigint GENERATED ALWAYS AS ((document ->> 'total')::bigint) STORED NOT NULL
        CHECK (total_cents BETWEEN 0 AND 9007199254740991),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, quote_id, version),
    CHECK (jsonb_typeof(document) = 'object'),
    CHECK (jsonb_typeof(document -> 'total') IS NOT DISTINCT FROM 'number'),
    CHECK (jsonb_typeof(document -> 'lines') IS NOT DISTINCT FROM 'array'),
    FOREIGN KEY (workspace_id, quote_id) REFERENCES myllo.quotes (workspace_id, id)
);

CREATE TABLE myllo.notes (
    workspace_id uuid NOT NULL REFERENCES myllo.workspaces (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    contact_id uuid,
    site_id uuid,
    deal_id uuid,
    quote_id uuid,
    body text NOT NULL CHECK (btrim(body) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, id),
    CHECK (num_nonnulls(contact_id, site_id, deal_id, quote_id) <= 1),
    FOREIGN KEY (workspace_id, contact_id) REFERENCES myllo.contacts (workspace_id, id),
    FOREIGN KEY (workspace_id, site_id) REFERENCES myllo.sites (workspace_id, id),
    FOREIGN KEY (workspace_id, deal_id) REFERENCES myllo.deals (workspace_id, id),
    FOREIGN KEY (workspace_id, quote_id) REFERENCES myllo.quotes (workspace_id, id)
);
CREATE INDEX notes_by_quote ON myllo.notes (workspace_id, quote_id);

CREATE TABLE myllo.attachments (
    workspace_id uuid NOT NULL REFERENCES myllo.workspaces (id),
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    quote_id uuid,
    note_id uuid,
    storage_key text GENERATED ALWAYS AS (workspace_id::text || '/' || id::text) STORED NOT NULL,
    file_name text NOT NULL CHECK (btrim(file_name) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, id),
    CHECK (num_nonnulls(quote_id, note_id) = 1),
    FOREIGN KEY (workspace_id, quote_id) REFERENCES myllo.quotes (workspace_id, id),
    FOREIGN KEY (workspace_id, note_id) REFERENCES myllo.notes (workspace_id, id)
);
CREATE INDEX attachments_by_quote ON myllo.attachments (workspace_id, quote_id);
CREATE INDEX attachments_by_note ON myllo.attachments (workspace_id, note_id);
