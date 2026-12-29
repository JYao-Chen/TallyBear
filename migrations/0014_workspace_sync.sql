-- Only a change indicator, never a copy of financial data. Within a
-- transaction (including bulk imports) touch each relevant scope once.
CREATE TABLE workspace_updates (
  scope text NOT NULL,
  resource uuid NOT NULL,
  changed_at timestamptz NOT NULL,
  writer bigint NOT NULL,
  PRIMARY KEY(scope,resource)
);
CREATE FUNCTION mark_workspace_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  original uuid;
  replacement uuid;
  item uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN original := (to_jsonb(OLD)->>TG_ARGV[1])::uuid; END IF;
  IF TG_OP <> 'DELETE' THEN replacement := (to_jsonb(NEW)->>TG_ARGV[1])::uuid; END IF;
  FOR item IN SELECT DISTINCT value FROM unnest(ARRAY[original,replacement]) AS x(value) WHERE value IS NOT NULL ORDER BY value
  LOOP
    INSERT INTO workspace_updates(scope,resource,changed_at,writer)
      VALUES(TG_ARGV[0],item,clock_timestamp(),txid_current())
      ON CONFLICT(scope,resource) DO UPDATE SET changed_at=clock_timestamp(),writer=excluded.writer
        WHERE workspace_updates.writer<>excluded.writer;
  END LOOP;
  RETURN NULL;
END;
$$;
-- Use statement transition tables for high-volume writes. Performance of
-- simultaneous bulk operations must not depend on the number of lines.
CREATE FUNCTION mark_ledger_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item uuid;
BEGIN
  FOR item IN SELECT DISTINCT book_id FROM ledger_changes ORDER BY book_id LOOP
    INSERT INTO workspace_updates(scope,resource,changed_at,writer) VALUES('book',item,clock_timestamp(),txid_current())
      ON CONFLICT(scope,resource) DO UPDATE SET changed_at=clock_timestamp(),writer=excluded.writer
        WHERE workspace_updates.writer<>excluded.writer;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE TRIGGER sync_entries_added AFTER INSERT ON transactions REFERENCING NEW TABLE AS ledger_changes FOR EACH STATEMENT EXECUTE FUNCTION mark_ledger_update();
CREATE TRIGGER sync_entries_updated AFTER UPDATE ON transactions REFERENCING NEW TABLE AS ledger_changes FOR EACH STATEMENT EXECUTE FUNCTION mark_ledger_update();
CREATE TRIGGER sync_entries_removed AFTER DELETE ON transactions REFERENCING OLD TABLE AS ledger_changes FOR EACH STATEMENT EXECUTE FUNCTION mark_ledger_update();
CREATE TRIGGER sync_entries_moved AFTER UPDATE OF book_id ON transactions FOR EACH ROW WHEN (OLD.book_id<>NEW.book_id) EXECUTE FUNCTION mark_workspace_update('book','book_id');
CREATE TRIGGER sync_account AFTER INSERT OR UPDATE OR DELETE ON accounts FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('wallet','id');
CREATE TRIGGER sync_adjustment AFTER INSERT OR UPDATE OR DELETE ON account_adjustments FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('wallet','account_id');
CREATE TRIGGER sync_members AFTER INSERT OR UPDATE OR DELETE ON members FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('access','user_id');
CREATE TRIGGER sync_family_members AFTER INSERT OR UPDATE OR DELETE ON family_members FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('access','user_id');
CREATE TRIGGER sync_family AFTER INSERT OR UPDATE OR DELETE ON family_movements FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('family','family_id');
CREATE TRIGGER sync_budget AFTER INSERT OR UPDATE OR DELETE ON budgets FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('book','book_id');
CREATE TRIGGER sync_schedule AFTER INSERT OR UPDATE OR DELETE ON bill_schedules FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('user','user_id');
CREATE TRIGGER sync_organizer AFTER INSERT OR UPDATE OR DELETE ON personal_entry_records FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('user','user_id');
CREATE TRIGGER sync_categories AFTER INSERT OR UPDATE OR DELETE ON category_preferences FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('user','user_id');
