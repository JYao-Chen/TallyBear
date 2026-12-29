-- Labels are a per-member view. Neither receipts nor shared entries are rewritten.
CREATE TABLE catalog_labels (
  book_id uuid NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('product','merchant')),
  source text NOT NULL,
  label text NOT NULL,
  unit text CHECK(unit IN ('kg','L','piece')),
  size numeric CHECK(size>0),
  PRIMARY KEY(book_id,user_id,kind,source),
  FOREIGN KEY(book_id,user_id) REFERENCES members(book_id,user_id) ON DELETE CASCADE,
  CHECK ((unit IS NULL)=(size IS NULL) AND (kind='product' OR unit IS NULL))
);
CREATE TRIGGER sync_catalog_label AFTER INSERT OR UPDATE OR DELETE ON catalog_labels FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('user','user_id');
