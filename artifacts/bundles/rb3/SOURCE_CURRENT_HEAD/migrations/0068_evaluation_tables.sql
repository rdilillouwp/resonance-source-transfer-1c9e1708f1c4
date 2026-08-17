CREATE TABLE IF NOT EXISTS "evaluation_sets" (
  "id" SERIAL PRIMARY KEY,
  "input_text" TEXT NOT NULL,
  "output_a" TEXT NOT NULL,
  "output_b" TEXT NOT NULL,
  "output_a_source" TEXT NOT NULL,
  "output_b_source" TEXT NOT NULL,
  "category" TEXT,
  "source_session_id" INTEGER REFERENCES sessions("id"),
  "evaluation_token" TEXT NOT NULL UNIQUE,
  "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "evaluation_responses" (
  "id" SERIAL PRIMARY KEY,
  "evaluation_set_id" INTEGER NOT NULL REFERENCES evaluation_sets("id"),
  "evaluator_id" TEXT NOT NULL,
  "depth_a" INTEGER NOT NULL,
  "depth_b" INTEGER NOT NULL,
  "accuracy_a" INTEGER NOT NULL,
  "accuracy_b" INTEGER NOT NULL,
  "specificity_a" INTEGER NOT NULL,
  "specificity_b" INTEGER NOT NULL,
  "actionability_a" INTEGER NOT NULL,
  "actionability_b" INTEGER NOT NULL,
  "winner" TEXT NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
