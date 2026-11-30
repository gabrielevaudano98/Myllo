ALTER TABLE myllo.quotes
    ADD COLUMN draft_version integer NOT NULL DEFAULT 1 CHECK (draft_version > 0);

CREATE INDEX quotes_by_creation ON myllo.quotes (workspace_id, created_at DESC, id DESC);
