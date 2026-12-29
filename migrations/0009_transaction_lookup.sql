-- Resolve linked copies, including legacy rows for which event_id is NULL.
CREATE INDEX transactions_event_lookup ON transactions ((COALESCE(event_id,id)),book_id);
CREATE INDEX transactions_live_refund_lookup ON transactions (refund_of)
  WHERE kind='refund' AND NOT deleted;
CREATE INDEX transactions_order_lookup ON transactions (book_id,order_id)
  WHERE NOT deleted AND order_id<>'';
