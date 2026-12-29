-- Retain financial changes in the book where they occurred. Do not copy
-- notes, photos, account numbers or personal profile data to history.
CREATE TABLE transaction_revisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  previous jsonb NOT NULL,
  current_value jsonb NOT NULL
);
CREATE INDEX transaction_revisions_entry ON transaction_revisions(transaction_id,book_id,id DESC);

CREATE FUNCTION record_transaction_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO transaction_revisions(transaction_id,book_id,previous,current_value) VALUES(
    NEW.id, NEW.book_id,
    jsonb_build_object('amount',OLD.amount,'kind',OLD.kind,'date',OLD.date,'category',OLD.category,'deleted',OLD.deleted),
    jsonb_build_object('amount',NEW.amount,'kind',NEW.kind,'date',NEW.date,'category',NEW.category,'deleted',NEW.deleted)
  );
  RETURN NEW;
END;
$$;
CREATE TRIGGER transaction_revision_saved
AFTER UPDATE OF amount,kind,date,category,deleted ON transactions
FOR EACH ROW WHEN (
  NEW.book_id = OLD.book_id AND
  (OLD.amount,OLD.kind,OLD.date,OLD.category,OLD.deleted)
    IS DISTINCT FROM (NEW.amount,NEW.kind,NEW.date,NEW.category,NEW.deleted)
) EXECUTE FUNCTION record_transaction_revision();
