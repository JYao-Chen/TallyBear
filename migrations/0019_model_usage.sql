ALTER TABLE ai_queue_settings ADD COLUMN image_concurrency integer NOT NULL DEFAULT 1 CHECK(image_concurrency BETWEEN 1 AND 8);
CREATE TABLE model_usage (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 feature text NOT NULL,
 model text NOT NULL,
 started_at timestamptz NOT NULL,
 elapsed_ms int NOT NULL,
 succeeded boolean NOT NULL,
 input_tokens bigint,
 output_tokens bigint,
 total_tokens bigint,
 cost numeric,
 currency text
);
CREATE INDEX model_usage_user ON model_usage(user_id,started_at);
CREATE INDEX category_rule_applications ON category_feedback(user_id,confirmed_at DESC) WHERE basis='rule';
