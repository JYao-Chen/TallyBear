-- Only whether confirmed fields changed, never an extra copy of the receipt.
CREATE TABLE recognition_checks (
 transaction_id uuid PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 checked_at timestamptz NOT NULL DEFAULT now(),
 amount boolean NOT NULL,
 category boolean,
 items boolean,
 order_id boolean
);
CREATE INDEX recognition_checks_user ON recognition_checks(user_id,checked_at DESC);
