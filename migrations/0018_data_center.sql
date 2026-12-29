CREATE TABLE data_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  temporary_days integer NOT NULL DEFAULT 7 CHECK(temporary_days IN (1,7,30)),
  material_days integer CHECK(material_days IN (7,30,90,365)),
  conversation_days integer CHECK(conversation_days IN (30,90,365)),
  keep_vouchers boolean NOT NULL DEFAULT false
);
CREATE TABLE personal_exports (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  files boolean NOT NULL,
  status text NOT NULL CHECK(status IN ('requested','running','complete','failed')),
  entries integer,
  attachments integer
);
CREATE INDEX exports_user ON personal_exports(user_id,created_at DESC);
CREATE TABLE operation_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  book_id uuid,
  operation text NOT NULL,
  entity_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX operation_log_actor ON operation_log(actor_id,id DESC);
CREATE INDEX operation_log_book ON operation_log(book_id,id DESC) WHERE book_id IS NOT NULL;

-- Store references and the specific action only, without any entry text or account details.
CREATE FUNCTION audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor uuid := NULLIF(current_setting('tallybear.actor',true),'')::uuid;
  ledger uuid;
  entity uuid;
  action text;
BEGIN
  IF actor IS NULL THEN RETURN NULL; END IF;
  CASE TG_TABLE_NAME
    WHEN 'transactions' THEN
      ledger := NEW.book_id;
      entity := NEW.id;
      action := CASE WHEN TG_OP='INSERT' THEN 'entry.new' WHEN OLD.deleted<>NEW.deleted THEN
           CASE WHEN NEW.deleted THEN 'entry.delete' ELSE 'entry.restore' END
           WHEN OLD.book_id<>NEW.book_id THEN 'entry.move' ELSE 'entry.edit' END;
    WHEN 'members' THEN
      ledger := COALESCE(NEW.book_id,OLD.book_id);
      entity := COALESCE(NEW.user_id,OLD.user_id);
      action := 'access.'||COALESCE(NEW.role,'remove');
    WHEN 'family_members' THEN
      entity := COALESCE(NEW.user_id,OLD.user_id);
      action := CASE WHEN TG_OP='INSERT' THEN 'family.join' ELSE 'family.leave' END;
    WHEN 'accounts' THEN
      entity:=NEW.id;
      action:='wallet.opening';
    WHEN 'account_adjustments' THEN
      entity:=NEW.account_id;
      action:='wallet.adjust';
    WHEN 'users' THEN
      entity:=NEW.id;
      action:=CASE WHEN NEW.disabled THEN 'access.disable' ELSE 'access.enable' END;
  END CASE;
  INSERT INTO operation_log(actor_id,book_id,operation,entity_id) VALUES(actor,ledger,action,entity);
  RETURN NULL;
END;
$$;
CREATE TRIGGER audit_entry AFTER INSERT OR UPDATE OF version,deleted,book_id,amount ON transactions FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER audit_access AFTER INSERT OR UPDATE OF role OR DELETE ON members FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER audit_family AFTER INSERT OR DELETE ON family_members FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER audit_adjust AFTER INSERT OR UPDATE OF effective_date ON account_adjustments FOR EACH ROW EXECUTE FUNCTION audit_change();
CREATE TRIGGER audit_opening AFTER UPDATE OF opening ON accounts FOR EACH ROW WHEN(OLD.opening<>NEW.opening) EXECUTE FUNCTION audit_change();
CREATE TRIGGER audit_disabled AFTER UPDATE OF disabled ON users FOR EACH ROW WHEN(OLD.disabled<>NEW.disabled) EXECUTE FUNCTION audit_change();
