-- Device controls use a separate opaque reference. Never expose the session digest.
ALTER TABLE sessions ADD COLUMN device_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE sessions ADD COLUMN device text;
ALTER TABLE sessions ADD COLUMN signed_in_at timestamptz;
CREATE INDEX sessions_user_expiry ON sessions(user_id,expires_at);
