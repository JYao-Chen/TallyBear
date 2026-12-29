-- Personal document metadata stays private even when a ledger is shared.
CREATE TABLE personal_entry_records (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  favorite boolean NOT NULL DEFAULT false,
  asset text NOT NULL DEFAULT '',
  warranty_until date,
  reimbursement text NOT NULL DEFAULT 'none' CHECK(reimbursement IN ('none','pending','submitted','received')),
  invoice text NOT NULL DEFAULT '',
  invoice_file uuid UNIQUE REFERENCES receipt_files(id) ON DELETE SET NULL,
  original_currency jsonb,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,book_id,transaction_id)
);
CREATE INDEX personal_entry_recent ON personal_entry_records(user_id,book_id,updated_at DESC);
