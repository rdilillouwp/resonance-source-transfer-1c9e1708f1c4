CREATE TABLE IF NOT EXISTS "benchmark_publications" (
  "id" serial PRIMARY KEY NOT NULL,
  "metric_name" text NOT NULL,
  "score" real NOT NULL,
  "run_date" timestamp NOT NULL,
  "benchmark_version" text NOT NULL DEFAULT '1.0',
  "methodology_summary" text NOT NULL,
  "source_run_id" integer,
  "publisher_note" text,
  "published_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
