export interface ValidatedCanaryAssessment {
  valid: boolean;
  errors: string[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonBlank(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function exactEmptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

/** Strict current-HEAD canary evidence contract accepted by the release gate. */
export function assessValidatedCanaryManifest(input: {
  manifest: unknown;
  expectedHead: string;
  expectedTree: string;
  expectedSourceFingerprint: string;
  expectedBaseUrl: string;
  nowMs: number;
  maxAgeMs: number;
}): ValidatedCanaryAssessment {
  const manifest = record(input.manifest);
  if (!manifest) return { valid: false, errors: ["manifest is not an object"] };
  const errors: string[] = [];

  if (manifest.schema_version !== 3) errors.push(`schema_version=${String(manifest.schema_version)} expected=3`);
  if (manifest.kind !== "authenticated_current_head_canary") errors.push(`kind=${String(manifest.kind)} is not authenticated_current_head_canary`);
  if (manifest.result !== "PASS") errors.push(`result=${String(manifest.result)} expected=PASS`);
  if (manifest.failure != null) errors.push("failure must be null on a PASS manifest");
  if (manifest.git_head !== input.expectedHead) errors.push(`git_head=${String(manifest.git_head)} expected=${input.expectedHead}`);
  if (manifest.git_tree !== input.expectedTree) errors.push(`git_tree=${String(manifest.git_tree)} expected=${input.expectedTree}`);
  if (manifest.source_fingerprint !== input.expectedSourceFingerprint) {
    errors.push(`source_fingerprint=${String(manifest.source_fingerprint)} does not match clean current HEAD`);
  }
  if (manifest.working_tree_dirty !== false) errors.push("working_tree_dirty must be false");

  const normalizedExpectedUrl = input.expectedBaseUrl.replace(/\/$/, "");
  const normalizedManifestUrl = typeof manifest.base_url === "string" ? manifest.base_url.replace(/\/$/, "") : "";
  if (normalizedManifestUrl !== normalizedExpectedUrl) {
    errors.push(`base_url=${normalizedManifestUrl || "missing"} expected=${normalizedExpectedUrl}`);
  }

  const finishedAtMs = typeof manifest.finished_at === "string" ? Date.parse(manifest.finished_at) : Number.NaN;
  const startedAtMs = typeof manifest.started_at === "string" ? Date.parse(manifest.started_at) : Number.NaN;
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(finishedAtMs) || finishedAtMs < startedAtMs) {
    errors.push("started_at/finished_at are invalid or reversed");
  } else {
    const ageMs = input.nowMs - finishedAtMs;
    if (ageMs < 0 || ageMs > input.maxAgeMs) {
      errors.push(`manifest age=${ageMs}ms exceeds allowed 0..${input.maxAgeMs}ms`);
    }
  }

  if (manifest.endpoint_state !== "published") errors.push(`endpoint_state=${String(manifest.endpoint_state)} expected=published`);
  if (!(["certified", "advisory"] as unknown[]).includes(manifest.publication_state)) {
    errors.push(`publication_state=${String(manifest.publication_state)} is not deliverable`);
  }
  if (!nonBlank(manifest.publication_id)) errors.push("publication_id is missing/blank");
  if (typeof manifest.public_answer_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(manifest.public_answer_sha256)) {
    errors.push("public_answer_sha256 is not a lowercase SHA-256");
  }
  if (typeof manifest.session_id !== "number" || !Number.isInteger(manifest.session_id) || manifest.session_id <= 0) {
    errors.push("session_id is not a positive integer");
  }

  const planned = manifest.planned_phase_count;
  const completed = manifest.distinct_completed_phase_count;
  if (typeof planned !== "number" || !Number.isInteger(planned) || planned <= 0) {
    errors.push("planned_phase_count must be a positive integer");
  }
  if (completed !== planned) errors.push(`distinct_completed_phase_count=${String(completed)} planned=${String(planned)}`);
  if (manifest.collective_plan_complete !== true) errors.push("collective_plan_complete must be true");
  if (manifest.phase_route_matches_plan !== true) errors.push("phase_route_matches_plan must be true");
  if (!exactEmptyArray(manifest.missing_phase_ids)) errors.push("missing_phase_ids must be an explicit empty array");
  if (!exactEmptyArray(manifest.failed_phase_ids)) errors.push("failed_phase_ids must be an explicit empty array");

  const executorCount = manifest.phase_executor_passed_count;
  if (typeof executorCount !== "number" || !Number.isInteger(executorCount) || executorCount <= 0) {
    errors.push("phase_executor_passed_count must be a positive integer");
  } else {
    if (manifest.attributed_phase_record_count !== executorCount) {
      errors.push(`model attribution count=${String(manifest.attributed_phase_record_count)} executor count=${executorCount}`);
    }
    if (manifest.timing_record_count !== executorCount) {
      errors.push(`timing count=${String(manifest.timing_record_count)} executor count=${executorCount}`);
    }
  }

  const linked = record(manifest.linked_observability);
  for (const key of [
    "auditTrace",
    "outputProvenance",
    "ownerPhaseModels",
    "phaseTimings",
    "modelAttribution",
    "canonicalPublication",
  ]) {
    if (linked?.[key] !== true) errors.push(`linked_observability.${key} must be true`);
  }

  return { valid: errors.length === 0, errors };
}
