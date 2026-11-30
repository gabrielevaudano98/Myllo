ALTER TABLE myllo.attachments
    ADD COLUMN media_type text,
    ADD COLUMN byte_size integer,
    ADD COLUMN content_sha256 text,
    ADD COLUMN upload_state text NOT NULL DEFAULT 'ready',
    ADD CONSTRAINT attachments_upload_state CHECK (upload_state IN ('pending', 'ready', 'deleting', 'removed')),
    ADD CONSTRAINT attachments_photo_metadata CHECK (
        (media_type IS NULL AND byte_size IS NULL AND content_sha256 IS NULL AND upload_state IN ('ready', 'removed'))
        OR (
            media_type IS NOT NULL AND media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')
            AND byte_size IS NOT NULL AND byte_size BETWEEN 1 AND 12582912
            AND content_sha256 IS NOT NULL AND content_sha256 ~ '^[0-9a-f]{64}$'
        )
    );
