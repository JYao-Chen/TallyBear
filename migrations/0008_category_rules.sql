-- Personal rules only preselect a category on an unsaved draft.
CREATE TABLE category_rules (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  merchant text NOT NULL CHECK(length(merchant) BETWEEN 1 AND 120),
  category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
  enabled boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id,merchant)
);
