-- Paid amounts can include a member's private records. Do not share a split
-- worksheet or merchant rules with other people who can see this activity.
CREATE TABLE activity_plans (
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version int NOT NULL DEFAULT 1,
  split jsonb,
  rule text NOT NULL DEFAULT '',
  PRIMARY KEY(activity_id,user_id)
);
CREATE TRIGGER sync_activity_plan AFTER INSERT OR UPDATE OR DELETE ON activity_plans FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('user','user_id');
CREATE TRIGGER sync_family_shares AFTER INSERT OR UPDATE OR DELETE ON family_expense_shares FOR EACH ROW EXECUTE FUNCTION mark_workspace_update('family','family_id');
