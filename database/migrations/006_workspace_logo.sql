ALTER TABLE myllo.workspaces
    ADD COLUMN logo_version integer NOT NULL DEFAULT 0 CHECK (logo_version >= 0),
    ADD COLUMN logo_slot smallint CHECK (logo_slot IN (0, 1)),
    ADD COLUMN logo_media_type text CHECK (logo_media_type IN ('image/png', 'image/jpeg', 'image/webp')),
    ADD COLUMN logo_byte_size integer CHECK (logo_byte_size BETWEEN 1 AND 1048576),
    ADD COLUMN logo_sha256 text CHECK (logo_sha256 ~ '^[0-9a-f]{64}$'),
    ADD COLUMN logo_cleanup_pending boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT workspaces_logo_metadata CHECK (
        (logo_slot IS NULL AND logo_media_type IS NULL AND logo_byte_size IS NULL AND logo_sha256 IS NULL)
        OR (logo_slot IS NOT NULL AND logo_media_type IS NOT NULL AND logo_byte_size IS NOT NULL
            AND logo_sha256 IS NOT NULL AND NOT logo_cleanup_pending)
    );

GRANT UPDATE (logo_version, logo_slot, logo_media_type, logo_byte_size, logo_sha256, logo_cleanup_pending)
    ON myllo.workspaces TO myllo_app;
