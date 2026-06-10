-- Task #1934 — Model Staleness Monitor: system_alerts table.
--
-- Stores one active alert per provider (model_staleness alert type).
-- Dismissed alerts are retained for audit history.
-- Safe to re-run: uses IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS "system_alerts" (
  "id" serial PRIMARY KEY NOT NULL,
  "alert_type" text NOT NULL DEFAULT 'model_staleness',
  "provider" text NOT NULL,
  "current_model" text NOT NULL,
  "detected_model" text NOT NULL,
  "detected_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "dismissed_at" timestamp,
  "last_checked_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "check_status" text NOT NULL DEFAULT 'update_available',
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
