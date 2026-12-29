CREATE TABLE budget_periods (
  id uuid PRIMARY KEY,
  book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('month','year','payday','custom')),
  amount bigint NOT NULL CHECK (amount>0),
  start_date date NOT NULL,
  end_date date,
  anchor_day smallint NOT NULL CHECK(anchor_day BETWEEN 1 AND 31),
  carry boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  CHECK ((kind='custom' AND end_date>=start_date AND end_date IS NOT NULL AND NOT carry)
    OR (kind<>'custom' AND end_date IS NULL))
);
CREATE INDEX budget_periods_book ON budget_periods(book_id);
CREATE TRIGGER sync_budget_periods AFTER INSERT OR UPDATE OR DELETE ON budget_periods FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('book','book_id');

CREATE TABLE credit_cycles (
  account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  statement_day smallint NOT NULL CHECK(statement_day BETWEEN 1 AND 31),
  payment_day smallint NOT NULL CHECK(payment_day BETWEEN 1 AND 31),
  version integer NOT NULL DEFAULT 1
);
CREATE TRIGGER sync_credit_cycle AFTER INSERT OR UPDATE OR DELETE ON credit_cycles FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('wallet','account_id');

CREATE TABLE saving_targets(
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid REFERENCES families(id) ON DELETE CASCADE,
  title text NOT NULL,
  target bigint NOT NULL CHECK(target>0),
  due_date date NOT NULL,
  archived boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1
);
CREATE INDEX saving_targets_owner ON saving_targets(owner_id);
CREATE INDEX saving_targets_family ON saving_targets(family_id) WHERE family_id IS NOT NULL;
CREATE TABLE saving_shares (
  target_id uuid NOT NULL REFERENCES saving_targets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount bigint NOT NULL CHECK(amount>=0),
  PRIMARY KEY(target_id,user_id)
);
CREATE TRIGGER sync_personal_target AFTER INSERT OR UPDATE OR DELETE ON saving_targets FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('user','owner_id');
CREATE TRIGGER sync_family_target AFTER INSERT OR UPDATE OR DELETE ON saving_targets FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('family','family_id');
