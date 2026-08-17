-- Migration 0086: Additive Capability Composition — merged capability document
-- Task #2215 (Slice 3/4): dedicated nullable jsonb column on sessions holding the
-- auditable MergedCapabilityDocument built BETWEEN phase execution and synthesis
-- when featureFlags.additiveCapabilityCompositionV1 is ON. NULL when the flag is
-- OFF or the session is not a composite run. Written ONCE at finalization (never
-- into adaptiveIntelligence) and excluded from every public surface (admin-only).

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS merged_capability_document JSONB;
