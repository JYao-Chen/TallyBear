CREATE TABLE statement_batches (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 180),
  state text NOT NULL DEFAULT 'review' CHECK (state IN ('review','posted','reversed')),
  version integer NOT NULL DEFAULT 1,
  summary jsonb NOT NULL,
  items jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  reversed_at timestamptz
);
CREATE INDEX statement_batches_owner ON statement_batches(user_id, book_id, updated_at DESC);
