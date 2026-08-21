export type RouteAccessPolicy = "admin-only" | "public-serialized" | "public-open" | "api-key-auth";

export interface RouteInventoryEntry {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  policy: RouteAccessPolicy;
  returnsSessionData: boolean;
  description: string;
}

export const ROUTE_INVENTORY: RouteInventoryEntry[] = [
  { method: "GET", path: "/api/health", policy: "public-open", returnsSessionData: false, description: "Process readiness and CSRF bootstrap health check" },
  { method: "GET", path: "/api/protocols", policy: "admin-only", returnsSessionData: false, description: "List protocols" },
  { method: "GET", path: "/api/protocols/:id", policy: "admin-only", returnsSessionData: false, description: "Get protocol" },
  { method: "POST", path: "/api/protocols", policy: "admin-only", returnsSessionData: false, description: "Create protocol" },
  { method: "GET", path: "/api/sessions", policy: "admin-only", returnsSessionData: true, description: "List sessions" },
  { method: "GET", path: "/api/admin/sessions/failure-reasons", policy: "admin-only", returnsSessionData: true, description: "Session failure reasons" },
  { method: "DELETE", path: "/api/admin/sessions/:id", policy: "admin-only", returnsSessionData: false, description: "Delete session (RESTRICT-guarded pre-flight check; returns 409 if constrained); supports banIp flag. Canonical safe path: POST /api/admin/sessions/:id/delete" },
  { method: "GET", path: "/api/admin/sessions/:id/delete-preview", policy: "admin-only", returnsSessionData: false, description: "Safe-delete preview (counts, RESTRICT check)" },
  { method: "POST", path: "/api/admin/sessions/:id/delete", policy: "admin-only", returnsSessionData: false, description: "Safe-delete session with RESTRICT guard" },
  { method: "POST", path: "/api/admin/sessions/bulk-purge", policy: "admin-only", returnsSessionData: false, description: "Bulk purge sessions" },
  { method: "GET", path: "/api/sessions/:id", policy: "admin-only", returnsSessionData: true, description: "Get session detail" },
  { method: "POST", path: "/api/sessions", policy: "admin-only", returnsSessionData: false, description: "Create session" },
  { method: "POST", path: "/api/sessions/:id/execute", policy: "admin-only", returnsSessionData: true, description: "Execute session" },
  { method: "POST", path: "/api/admin/sessions/:id/override-hardlock", policy: "admin-only", returnsSessionData: false, description: "Override hardlock" },
  { method: "POST", path: "/api/admin/sessions/:id/unstick", policy: "admin-only", returnsSessionData: false, description: "Unstick session" },
  { method: "POST", path: "/api/admin/sessions/:id/force-resume", policy: "admin-only", returnsSessionData: false, description: "Force resume session" },
  { method: "POST", path: "/api/admin/sessions/:id/force-fail", policy: "admin-only", returnsSessionData: false, description: "Force fail session" },
  { method: "GET", path: "/api/admin/sessions/stuck", policy: "admin-only", returnsSessionData: true, description: "Stuck sessions" },
  { method: "GET", path: "/api/sessions/:id/logs", policy: "admin-only", returnsSessionData: true, description: "Session audit logs" },
  { method: "GET", path: "/api/logs", policy: "admin-only", returnsSessionData: true, description: "Global audit log list; accepts optional sessionId query param (guarded by requireAdminToken)" },
  { method: "GET", path: "/api/sessions/:id/phases", policy: "admin-only", returnsSessionData: true, description: "Session phases" },
  { method: "PATCH", path: "/api/sessions/:id/notify-email", policy: "public-serialized", returnsSessionData: false, description: "Set notification email" },
  { method: "GET", path: "/api/runtime-stats", policy: "public-open", returnsSessionData: false, description: "Runtime stats" },
  { method: "GET", path: "/api/admin/check", policy: "admin-only", returnsSessionData: false, description: "Admin check" },
  { method: "GET", path: "/api/admin/search", policy: "admin-only", returnsSessionData: true, description: "Admin search" },
  { method: "GET", path: "/api/admin/schema-health", policy: "admin-only", returnsSessionData: false, description: "Schema health" },
  { method: "POST", path: "/api/admin/logout", policy: "admin-only", returnsSessionData: false, description: "Admin logout" },
  { method: "GET", path: "/api/admin/bans", policy: "admin-only", returnsSessionData: false, description: "List bans" },
  { method: "DELETE", path: "/api/admin/bans/:ip", policy: "admin-only", returnsSessionData: false, description: "Remove ban" },
  { method: "GET", path: "/api/admin/invites", policy: "admin-only", returnsSessionData: false, description: "List invites" },
  { method: "POST", path: "/api/admin/invites", policy: "admin-only", returnsSessionData: false, description: "Create invite" },
  { method: "PATCH", path: "/api/admin/invites/:id", policy: "admin-only", returnsSessionData: false, description: "Update invite" },
  { method: "GET", path: "/api/admin/invites/:id/sessions", policy: "admin-only", returnsSessionData: true, description: "Invite sessions" },
  { method: "DELETE", path: "/api/admin/invites/:id", policy: "admin-only", returnsSessionData: false, description: "Delete invite" },
  { method: "POST", path: "/api/admin/invites/generate-pitch", policy: "admin-only", returnsSessionData: false, description: "Generate pitch" },
  { method: "POST", path: "/api/admin/invites/:id/personalization", policy: "admin-only", returnsSessionData: false, description: "Set personalization" },
  { method: "GET", path: "/api/admin/invites/:id/personalization", policy: "admin-only", returnsSessionData: false, description: "Get personalization" },
  { method: "GET", path: "/api/admin/access-requests", policy: "admin-only", returnsSessionData: false, description: "List access requests" },
  { method: "GET", path: "/api/admin/access-requests/:id", policy: "admin-only", returnsSessionData: false, description: "Get access request" },
  { method: "POST", path: "/api/admin/access-requests/:id/approve", policy: "admin-only", returnsSessionData: false, description: "Approve access request" },
  { method: "POST", path: "/api/admin/access-requests/:id/reject", policy: "admin-only", returnsSessionData: false, description: "Reject access request" },
  { method: "GET", path: "/api/admin/sessions/:id/full-export", policy: "admin-only", returnsSessionData: true, description: "Full session export" },
  { method: "GET", path: "/api/admin/sessions/:id/content", policy: "admin-only", returnsSessionData: true, description: "Session content" },
  { method: "GET", path: "/api/admin/sessions/:id/constraint-selection", policy: "admin-only", returnsSessionData: true, description: "Constraint selection" },
  { method: "GET", path: "/api/admin/log-sessions", policy: "admin-only", returnsSessionData: true, description: "Log sessions" },
  { method: "POST", path: "/api/admin/log-sessions", policy: "admin-only", returnsSessionData: false, description: "Create log session" },
  { method: "DELETE", path: "/api/admin/log-sessions/:id", policy: "admin-only", returnsSessionData: false, description: "Delete log session" },
  { method: "GET", path: "/api/admin/settings/pricing", policy: "admin-only", returnsSessionData: false, description: "Get pricing" },
  { method: "POST", path: "/api/admin/settings/pricing", policy: "admin-only", returnsSessionData: false, description: "Set pricing" },
  { method: "GET", path: "/api/admin/settings/shielded", policy: "admin-only", returnsSessionData: false, description: "Get shielded settings" },
  { method: "POST", path: "/api/admin/settings/shielded", policy: "admin-only", returnsSessionData: false, description: "Set shielded settings" },
  { method: "POST", path: "/api/admin/shielded/compare", policy: "admin-only", returnsSessionData: true, description: "Shielded comparison" },
  { method: "POST", path: "/api/admin/shielded/prompt-audit", policy: "admin-only", returnsSessionData: true, description: "Prompt audit" },
  { method: "GET", path: "/api/admin/emergence/functions", policy: "admin-only", returnsSessionData: false, description: "Emergence functions" },
  { method: "GET", path: "/api/admin/emergence/functions/:efId", policy: "admin-only", returnsSessionData: false, description: "Get emergence function" },
  { method: "PATCH", path: "/api/admin/emergence/functions/:efId/status", policy: "admin-only", returnsSessionData: false, description: "Update EF status" },
  { method: "POST", path: "/api/admin/emergence/functions/:efId/promote", policy: "admin-only", returnsSessionData: false, description: "Promote EF" },
  { method: "GET", path: "/api/admin/emergence/stats", policy: "admin-only", returnsSessionData: false, description: "Emergence stats" },
  { method: "GET", path: "/api/admin/emergence/diagnostics", policy: "admin-only", returnsSessionData: true, description: "Emergence diagnostics" },
  { method: "POST", path: "/api/admin/emergence/stress-test", policy: "admin-only", returnsSessionData: false, description: "Stress test" },
  { method: "GET", path: "/api/admin/emergence/stress-test/latest", policy: "admin-only", returnsSessionData: false, description: "Latest stress test" },
  { method: "GET", path: "/api/admin/emergence/stress-test/:runId", policy: "admin-only", returnsSessionData: false, description: "Get stress test" },
  { method: "POST", path: "/api/admin/emergence/stress-test/:runId/stop", policy: "admin-only", returnsSessionData: false, description: "Stop stress test" },
  { method: "POST", path: "/api/admin/intelligence/backfill", policy: "admin-only", returnsSessionData: false, description: "Intelligence backfill" },
  { method: "POST", path: "/api/admin/intelligence/backfill/:sessionId", policy: "admin-only", returnsSessionData: false, description: "Session intelligence backfill" },
  { method: "POST", path: "/api/sessions/:id/perspective-analysis", policy: "admin-only", returnsSessionData: true, description: "Run perspective analysis" },
  { method: "GET", path: "/api/sessions/:id/perspective-analysis", policy: "admin-only", returnsSessionData: true, description: "Get perspective analysis" },
  { method: "GET", path: "/api/admin/perspective-diagnostics", policy: "admin-only", returnsSessionData: true, description: "Perspective diagnostics" },
  { method: "GET", path: "/api/admin/usage", policy: "admin-only", returnsSessionData: true, description: "Usage stats" },
  { method: "GET", path: "/api/admin/sessions/usage", policy: "admin-only", returnsSessionData: true, description: "Session usage" },
  { method: "GET", path: "/api/admin/analytics", policy: "admin-only", returnsSessionData: true, description: "Analytics" },
  { method: "GET", path: "/api/admin/ip-detail/:ip", policy: "admin-only", returnsSessionData: true, description: "IP detail" },
  { method: "POST", path: "/api/admin/test-run", policy: "admin-only", returnsSessionData: true, description: "Start test run" },
  { method: "GET", path: "/api/admin/test-run/:id", policy: "admin-only", returnsSessionData: true, description: "Get test run" },
  { method: "POST", path: "/api/public/sessions/:id/stop", policy: "public-serialized", returnsSessionData: false, description: "Stop session" },
  { method: "POST", path: "/api/public/sessions/:id/auto-run", policy: "public-serialized", returnsSessionData: true, description: "Auto-run session" },
  { method: "GET", path: "/api/public/sessions/:id/auto-run-status", policy: "public-serialized", returnsSessionData: true, description: "Auto-run status" },
  { method: "POST", path: "/api/admin/test-run/:id/stop", policy: "admin-only", returnsSessionData: false, description: "Stop test run" },
  { method: "POST", path: "/api/admin/sequential-run", policy: "admin-only", returnsSessionData: true, description: "Start sequential run" },
  { method: "GET", path: "/api/admin/sequential-run/:id", policy: "admin-only", returnsSessionData: true, description: "Get sequential run" },
  { method: "GET", path: "/api/admin/sequential-run/:id/telemetry", policy: "admin-only", returnsSessionData: true, description: "Sequential run telemetry" },
  { method: "GET", path: "/api/admin/sessions/:id/executive-summary", policy: "admin-only", returnsSessionData: true, description: "Executive summary" },
  { method: "GET", path: "/api/admin/capability-manifest", policy: "admin-only", returnsSessionData: false, description: "Production feature-state capability manifest" },
  { method: "GET", path: "/api/admin/cross-phase-referee/metrics", policy: "admin-only", returnsSessionData: true, description: "Cross-phase referee rollup metrics" },
  { method: "POST", path: "/api/admin/sequential-run/:id/resume", policy: "admin-only", returnsSessionData: false, description: "Resume sequential run" },
  { method: "GET", path: "/api/admin/symbol-intelligence", policy: "admin-only", returnsSessionData: true, description: "Symbol intelligence" },
  { method: "GET", path: "/api/admin/creator-insights", policy: "admin-only", returnsSessionData: true, description: "Creator insights" },
  { method: "POST", path: "/api/sessions/:id/generate-visual", policy: "admin-only", returnsSessionData: false, description: "Generate visual" },
  { method: "GET", path: "/api/sessions/:id/ip-protection", policy: "admin-only", returnsSessionData: true, description: "IP protection" },
  { method: "POST", path: "/api/sessions/:id/ai-summary", policy: "public-serialized", returnsSessionData: true, description: "AI summary" },
  { method: "GET", path: "/api/sessions/:id/output-bundle", policy: "public-serialized", returnsSessionData: true, description: "Output bundle" },
  { method: "POST", path: "/api/admin/sessions/:id/recompute-bundle", policy: "admin-only", returnsSessionData: true, description: "Recompute bundle" },
  { method: "POST", path: "/api/sessions/:id/comparative-analysis", policy: "public-serialized", returnsSessionData: true, description: "Comparative analysis" },
  { method: "GET", path: "/api/sessions/:id/objective-scores", policy: "public-serialized", returnsSessionData: true, description: "Objective scores" },
  { method: "POST", path: "/api/public/invite/redeem", policy: "public-open", returnsSessionData: false, description: "Redeem invite" },
  { method: "POST", path: "/api/admin/sessions/:id/run-pattern-scan", policy: "admin-only", returnsSessionData: true, description: "Run pattern scan" },
  { method: "POST", path: "/api/admin/analysis/backfill", policy: "admin-only", returnsSessionData: false, description: "Analysis backfill" },
  { method: "POST", path: "/api/admin/sessions/:id/behavioral-events", policy: "admin-only", returnsSessionData: false, description: "Post behavioral events" },
  { method: "GET", path: "/api/admin/sessions/:id/behavioral-events", policy: "admin-only", returnsSessionData: true, description: "Get behavioral events" },
  { method: "GET", path: "/api/admin/sessions/:id/behavioral-resonance", policy: "admin-only", returnsSessionData: true, description: "Behavioral resonance" },
  { method: "POST", path: "/api/admin/sessions/:id/run-phase-15b", policy: "admin-only", returnsSessionData: true, description: "Run phase 15b" },
  { method: "GET", path: "/api/admin/sessions/:id/evidence-credibility", policy: "admin-only", returnsSessionData: true, description: "Evidence credibility" },
  { method: "POST", path: "/api/admin/sessions/:id/run-phase-9b", policy: "admin-only", returnsSessionData: false, description: "Run phase 9b" },
  { method: "GET", path: "/api/admin/behavioral-resonance/summary", policy: "admin-only", returnsSessionData: true, description: "BR summary" },
  { method: "GET", path: "/api/admin/behavioral-resonance/scores", policy: "admin-only", returnsSessionData: true, description: "BR scores" },
  { method: "GET", path: "/api/admin/behavioral-resonance/patterns", policy: "admin-only", returnsSessionData: true, description: "BR patterns" },
  { method: "GET", path: "/api/admin/behavioral-resonance/citations", policy: "admin-only", returnsSessionData: true, description: "BR citations" },
  { method: "GET", path: "/api/admin/behavioral-resonance/correlations", policy: "admin-only", returnsSessionData: true, description: "BR correlations" },
  { method: "GET", path: "/api/admin/behavioral-resonance/feedback-loop-status", policy: "admin-only", returnsSessionData: true, description: "BR feedback loop" },
  { method: "GET", path: "/api/admin/resonance-patterns", policy: "admin-only", returnsSessionData: true, description: "Resonance patterns" },
  { method: "GET", path: "/api/admin/resonance-patterns/summary", policy: "admin-only", returnsSessionData: true, description: "Resonance patterns summary" },
  { method: "GET", path: "/api/admin/resonance-patterns/emergent", policy: "admin-only", returnsSessionData: true, description: "Emergent patterns" },
  { method: "GET", path: "/api/admin/resonance-patterns/:id", policy: "admin-only", returnsSessionData: true, description: "Get resonance pattern" },
  { method: "GET", path: "/api/admin/resonance-patterns/:id/evolution", policy: "admin-only", returnsSessionData: true, description: "Pattern evolution" },
  { method: "GET", path: "/api/admin/pattern-evolution-logs", policy: "admin-only", returnsSessionData: true, description: "Pattern evolution logs" },
  { method: "POST", path: "/api/evidence/intake", policy: "public-open", returnsSessionData: false, description: "Evidence intake" },
  { method: "POST", path: "/api/evidence/score", policy: "public-open", returnsSessionData: false, description: "Evidence score" },
  { method: "POST", path: "/api/evidence/evaluate", policy: "public-open", returnsSessionData: false, description: "Evidence evaluate" },
  { method: "POST", path: "/api/memory/pattern/store", policy: "public-open", returnsSessionData: false, description: "Store memory pattern" },
  { method: "GET", path: "/api/admin/evidence", policy: "admin-only", returnsSessionData: true, description: "List evidence" },
  { method: "GET", path: "/api/admin/evidence/:id", policy: "admin-only", returnsSessionData: true, description: "Get evidence" },
  { method: "POST", path: "/api/admin/evidence/:id/quarantine", policy: "admin-only", returnsSessionData: false, description: "Quarantine evidence" },
  { method: "POST", path: "/api/admin/evidence/:id/flag-adversarial", policy: "admin-only", returnsSessionData: false, description: "Flag adversarial" },
  { method: "POST", path: "/api/admin/evidence/claims/:claimId/override", policy: "admin-only", returnsSessionData: false, description: "Override claim" },
  { method: "POST", path: "/api/admin/ecpe-memory/:id/remove", policy: "admin-only", returnsSessionData: false, description: "Remove ECPE memory" },
  { method: "GET", path: "/api/admin/ecpe-memory", policy: "admin-only", returnsSessionData: true, description: "ECPE memory" },
  { method: "GET", path: "/api/admin/ecpe-contradictions", policy: "admin-only", returnsSessionData: true, description: "ECPE contradictions" },
  { method: "POST", path: "/api/admin/conflict/detect", policy: "admin-only", returnsSessionData: true, description: "Detect conflicts" },
  { method: "POST", path: "/api/admin/conflict/resolve", policy: "admin-only", returnsSessionData: false, description: "Resolve conflict" },
  { method: "POST", path: "/api/admin/conflict/batch-resolve", policy: "admin-only", returnsSessionData: false, description: "Batch resolve conflicts" },
  { method: "GET", path: "/api/admin/sessions/:id/conflict-report", policy: "admin-only", returnsSessionData: true, description: "Conflict report" },
  { method: "POST", path: "/api/admin/explain/session/:id", policy: "admin-only", returnsSessionData: true, description: "Explain session" },
  { method: "POST", path: "/api/admin/explain/system", policy: "admin-only", returnsSessionData: false, description: "Explain system" },
  { method: "POST", path: "/api/admin/forensic-audit", policy: "admin-only", returnsSessionData: true, description: "Forensic audit" },
  { method: "GET", path: "/api/admin/sessions/:id/goal-validation", policy: "admin-only", returnsSessionData: true, description: "Goal validation" },
  { method: "GET", path: "/api/admin/sessions/:id/adaptive-intelligence", policy: "admin-only", returnsSessionData: true, description: "Adaptive intelligence" },
  { method: "GET", path: "/api/memory/entries", policy: "public-open", returnsSessionData: false, description: "Memory entries" },
  { method: "DELETE", path: "/api/memory/entries/:id", policy: "public-open", returnsSessionData: false, description: "Delete memory entry" },
  { method: "GET", path: "/api/memory/status", policy: "public-open", returnsSessionData: false, description: "Memory status" },
  { method: "POST", path: "/api/admin/benchmarks/seed", policy: "admin-only", returnsSessionData: false, description: "Seed benchmarks" },
  { method: "POST", path: "/api/admin/benchmarks/:id/run", policy: "admin-only", returnsSessionData: true, description: "Run benchmark" },
  { method: "GET", path: "/api/admin/benchmarks", policy: "admin-only", returnsSessionData: true, description: "List benchmarks" },
  { method: "GET", path: "/api/admin/benchmarks/aggregate", policy: "admin-only", returnsSessionData: true, description: "Benchmark aggregate" },
  { method: "GET", path: "/api/admin/benchmarks/export", policy: "admin-only", returnsSessionData: true, description: "Export benchmarks" },
  { method: "POST", path: "/api/admin/benchmarks/run-batch", policy: "admin-only", returnsSessionData: true, description: "Batch run benchmarks" },
  { method: "GET", path: "/api/admin/benchmarks/models", policy: "admin-only", returnsSessionData: false, description: "List available benchmark models" },
  { method: "GET", path: "/api/admin/benchmarks/runs", policy: "admin-only", returnsSessionData: false, description: "List benchmark runs" },
  { method: "GET", path: "/api/admin/benchmarks/runs/:id", policy: "admin-only", returnsSessionData: false, description: "Get benchmark run details" },
  { method: "GET", path: "/api/admin/analytics/trends", policy: "admin-only", returnsSessionData: true, description: "Analytics trends" },
  { method: "POST", path: "/api/admin/evaluations/create", policy: "admin-only", returnsSessionData: false, description: "Create evaluation" },
  { method: "POST", path: "/api/admin/evaluations/create-batch", policy: "admin-only", returnsSessionData: false, description: "Create batch evaluations" },
  { method: "GET", path: "/api/admin/evaluations", policy: "admin-only", returnsSessionData: true, description: "List evaluations" },
  { method: "GET", path: "/api/admin/evaluations/aggregate", policy: "admin-only", returnsSessionData: true, description: "Evaluation aggregate" },
  { method: "GET", path: "/api/admin/evaluations/:id/responses", policy: "admin-only", returnsSessionData: true, description: "Evaluation responses" },
  { method: "DELETE", path: "/api/admin/evaluations/:id", policy: "admin-only", returnsSessionData: false, description: "Delete evaluation" },
  { method: "GET", path: "/api/public/evaluate/:token", policy: "public-open", returnsSessionData: false, description: "Public evaluate" },
  { method: "POST", path: "/api/public/evaluate/:token", policy: "public-open", returnsSessionData: false, description: "Submit evaluation" },
  { method: "GET", path: "/api/public/benchmark-stats", policy: "public-open", returnsSessionData: false, description: "Public benchmark stats" },

  { method: "GET", path: "/api/public/invite/preview/:code", policy: "public-open", returnsSessionData: false, description: "Invite preview" },
  { method: "POST", path: "/api/public/calibration-profile", policy: "public-open", returnsSessionData: false, description: "Save calibration" },
  { method: "GET", path: "/api/public/calibration-profile", policy: "public-open", returnsSessionData: false, description: "Get calibration" },
  { method: "POST", path: "/api/public/generate-landing", policy: "public-open", returnsSessionData: false, description: "Generate landing" },
  { method: "POST", path: "/api/public/logout", policy: "public-open", returnsSessionData: false, description: "Public logout" },
  { method: "POST", path: "/api/public/access-request", policy: "public-open", returnsSessionData: false, description: "Access request" },
  { method: "GET", path: "/api/public/profile", policy: "public-open", returnsSessionData: false, description: "Get profile" },
  { method: "POST", path: "/api/public/request-uses", policy: "public-open", returnsSessionData: false, description: "Request uses" },
  { method: "POST", path: "/api/public/purchase-credits/create-order", policy: "public-open", returnsSessionData: false, description: "Create purchase order" },
  { method: "POST", path: "/api/public/purchase-credits/capture-order", policy: "public-open", returnsSessionData: false, description: "Capture purchase order" },
  { method: "GET", path: "/api/public/reviews", policy: "public-open", returnsSessionData: false, description: "Get reviews" },
  { method: "POST", path: "/api/public/feedback", policy: "public-open", returnsSessionData: false, description: "Submit feedback" },
  { method: "GET", path: "/api/admin/reviews", policy: "admin-only", returnsSessionData: false, description: "List review moderation queue" },
  { method: "PATCH", path: "/api/admin/reviews/:id", policy: "admin-only", returnsSessionData: false, description: "Moderate review publication" },
  { method: "POST", path: "/api/public/sessions/:id/behavioral-events", policy: "public-open", returnsSessionData: false, description: "Post behavioral events" },
  { method: "GET", path: "/api/public/session-history", policy: "public-serialized", returnsSessionData: true, description: "Session history" },
  { method: "POST", path: "/api/public/check-results", policy: "public-serialized", returnsSessionData: true, description: "Check results" },
  { method: "GET", path: "/api/public/memory", policy: "public-open", returnsSessionData: false, description: "Get memory" },
  { method: "POST", path: "/api/public/memory/toggle", policy: "public-open", returnsSessionData: false, description: "Toggle memory" },
  { method: "DELETE", path: "/api/public/memory/entries/:id", policy: "public-open", returnsSessionData: false, description: "Delete memory entry" },
  { method: "DELETE", path: "/api/public/memory/all", policy: "public-open", returnsSessionData: false, description: "Delete all memory" },
  { method: "GET", path: "/api/public/memory/session/:id", policy: "public-open", returnsSessionData: false, description: "Session memory" },
  { method: "GET", path: "/api/public/sessions/:id/phases", policy: "public-serialized", returnsSessionData: true, description: "Public session phases" },
  { method: "GET", path: "/api/public/token-info", policy: "public-open", returnsSessionData: false, description: "Token info" },
  { method: "GET", path: "/api/public/system-stats", policy: "public-open", returnsSessionData: false, description: "System stats" },
  { method: "POST", path: "/api/public/run", policy: "public-serialized", returnsSessionData: true, description: "Public run" },
  { method: "POST", path: "/api/public/session/:id/interaction-signal", policy: "public-open", returnsSessionData: false, description: "Interaction signal" },
  { method: "POST", path: "/api/public/run-comparison", policy: "public-serialized", returnsSessionData: true, description: "Run comparison" },
  { method: "GET", path: "/api/public/sessions/:id/certificate", policy: "public-serialized", returnsSessionData: true, description: "Get certificate" },
  // Shareable certified records
  { method: "POST", path: "/api/sessions/:id/share-record", policy: "public-serialized", returnsSessionData: true, description: "Create shareable certified record" },
  { method: "GET", path: "/api/shared-records/:recordId", policy: "public-open", returnsSessionData: false, description: "Fetch shared record (public)" },
  { method: "GET", path: "/api/shared-records/:recordId/verify", policy: "public-open", returnsSessionData: false, description: "Verify shared record HMAC (public)" },
  { method: "GET", path: "/api/shared-records/:recordId/export", policy: "public-open", returnsSessionData: false, description: "Export shared record HTML (public)" },
  { method: "PUT", path: "/api/admin/orgs/:id/share-settings", policy: "admin-only", returnsSessionData: false, description: "Toggle org share certified records gate" },
  { method: "GET", path: "/api/admin/nda/versions", policy: "admin-only", returnsSessionData: false, description: "List NDA versions" },
  { method: "POST", path: "/api/admin/nda/versions", policy: "admin-only", returnsSessionData: false, description: "Create NDA version" },
  { method: "GET", path: "/api/admin/nda/template", policy: "admin-only", returnsSessionData: false, description: "Get NDA template" },
  { method: "POST", path: "/api/admin/nda/versions/:id/revoke", policy: "admin-only", returnsSessionData: false, description: "Revoke NDA version" },
  { method: "PUT", path: "/api/admin/invites/:id/nda", policy: "admin-only", returnsSessionData: false, description: "Update invite NDA" },
  { method: "GET", path: "/api/admin/nda/acceptances", policy: "admin-only", returnsSessionData: false, description: "List NDA acceptances" },
  { method: "GET", path: "/api/admin/nda/acceptances/export", policy: "admin-only", returnsSessionData: false, description: "Export NDA acceptances" },
  { method: "GET", path: "/api/admin/nda/acceptances/:id/artifact", policy: "admin-only", returnsSessionData: false, description: "Get NDA artifact" },
  { method: "GET", path: "/api/admin/nda/check", policy: "admin-only", returnsSessionData: false, description: "Check NDA status" },
  { method: "GET", path: "/api/public/status/:id", policy: "public-serialized", returnsSessionData: true, description: "Session status" },
  { method: "GET", path: "/api/public/session/:id/view", policy: "public-serialized", returnsSessionData: true, description: "Session view" },
  { method: "GET", path: "/api/public/session/:id/proof-payload", policy: "public-serialized", returnsSessionData: true, description: "Proof payload" },
  { method: "GET", path: "/api/public/session/:id/synthesized-report", policy: "public-serialized", returnsSessionData: true, description: "Synthesized report" },
  { method: "GET", path: "/api/public/session/:id/objective-scores", policy: "public-serialized", returnsSessionData: true, description: "Public objective scores" },
  { method: "POST", path: "/api/public/session/:id/ai-summary", policy: "public-serialized", returnsSessionData: true, description: "Public AI summary" },
  { method: "GET", path: "/api/public/auth-status", policy: "public-open", returnsSessionData: false, description: "Auth status" },
  { method: "GET", path: "/api/public/my-subscription", policy: "public-open", returnsSessionData: false, description: "My subscription" },
  { method: "GET", path: "/api/public/subscription-plans", policy: "public-open", returnsSessionData: false, description: "Subscription plans" },
  { method: "POST", path: "/api/public/subscribe", policy: "public-open", returnsSessionData: false, description: "Subscribe" },
  { method: "POST", path: "/api/public/subscribe/capture", policy: "public-open", returnsSessionData: false, description: "Capture subscription" },
  { method: "GET", path: "/api/public/terms-status", policy: "public-open", returnsSessionData: false, description: "Terms status" },
  { method: "POST", path: "/api/public/accept-terms", policy: "public-open", returnsSessionData: false, description: "Accept terms" },
  { method: "PATCH", path: "/api/public/display-mode-preference", policy: "public-open", returnsSessionData: false, description: "Display mode pref" },
  { method: "GET", path: "/api/public/comparison-group/:groupId/status", policy: "public-serialized", returnsSessionData: true, description: "Comparison group status" },
  { method: "POST", path: "/api/public/comparison-group/:groupId/cross-model-summary", policy: "public-serialized", returnsSessionData: true, description: "Cross model summary" },
  { method: "POST", path: "/api/public/api-access-request", policy: "public-open", returnsSessionData: false, description: "API access request" },

  { method: "GET", path: "/api/auth/me", policy: "public-open", returnsSessionData: false, description: "Get current user" },
  { method: "POST", path: "/api/auth/register", policy: "public-open", returnsSessionData: false, description: "Register" },
  { method: "POST", path: "/api/auth/login", policy: "public-open", returnsSessionData: false, description: "Login" },
  { method: "POST", path: "/api/auth/logout", policy: "public-open", returnsSessionData: false, description: "Logout" },
  { method: "POST", path: "/api/auth/session-token", policy: "public-open", returnsSessionData: false, description: "Session token" },
  { method: "POST", path: "/api/auth/forgot-password", policy: "public-open", returnsSessionData: false, description: "Forgot password" },
  { method: "POST", path: "/api/auth/reset-password", policy: "public-open", returnsSessionData: false, description: "Reset password" },
  { method: "POST", path: "/api/auth/set-password", policy: "public-open", returnsSessionData: false, description: "Set password" },
  { method: "GET", path: "/api/auth/verify-email", policy: "public-open", returnsSessionData: false, description: "Verify email" },
  { method: "POST", path: "/api/auth/resend-verification", policy: "public-open", returnsSessionData: false, description: "Resend verification" },
  { method: "POST", path: "/api/auth/2fa/setup", policy: "public-open", returnsSessionData: false, description: "2FA setup" },
  { method: "POST", path: "/api/auth/2fa/verify", policy: "public-open", returnsSessionData: false, description: "2FA verify" },
  { method: "POST", path: "/api/auth/2fa/disable", policy: "public-open", returnsSessionData: false, description: "2FA disable" },
  { method: "GET", path: "/api/auth/oauth/google", policy: "public-open", returnsSessionData: false, description: "OAuth Google" },
  { method: "GET", path: "/api/auth/oauth/google/callback", policy: "public-open", returnsSessionData: false, description: "OAuth Google callback" },
  { method: "GET", path: "/api/auth/oauth/github", policy: "public-open", returnsSessionData: false, description: "OAuth GitHub" },
  { method: "GET", path: "/api/auth/oauth/github/callback", policy: "public-open", returnsSessionData: false, description: "OAuth GitHub callback" },
  { method: "GET", path: "/api/auth/oauth-providers", policy: "public-open", returnsSessionData: false, description: "OAuth providers" },
  { method: "POST", path: "/api/auth/link-sessions", policy: "public-open", returnsSessionData: false, description: "Link sessions" },

  { method: "POST", path: "/v1/parses", policy: "api-key-auth", returnsSessionData: true, description: "V1 create parse" },
  { method: "GET", path: "/v1/parses/:id", policy: "api-key-auth", returnsSessionData: true, description: "V1 get parse" },
  { method: "GET", path: "/v1/usage", policy: "api-key-auth", returnsSessionData: false, description: "V1 usage" },
  { method: "GET", path: "/api/admin/api-access-requests", policy: "admin-only", returnsSessionData: false, description: "List API access requests" },
  { method: "GET", path: "/api/admin/api-access-requests/:id", policy: "admin-only", returnsSessionData: false, description: "Get API access request" },
  { method: "POST", path: "/api/admin/api-access-requests/:id/approve", policy: "admin-only", returnsSessionData: false, description: "Approve API access" },
  { method: "POST", path: "/api/admin/api-access-requests/:id/reject", policy: "admin-only", returnsSessionData: false, description: "Reject API access" },
  { method: "GET", path: "/api/admin/protocol-tiers", policy: "admin-only", returnsSessionData: false, description: "Protocol tiers" },
  { method: "GET", path: "/v1/health", policy: "public-open", returnsSessionData: false, description: "V1 health check" },
  { method: "GET", path: "/v1/system-manifest", policy: "public-open", returnsSessionData: false, description: "System manifest" },
  { method: "POST", path: "/v1/verify", policy: "public-open", returnsSessionData: false, description: "V1 verify proof" },
  { method: "GET", path: "/v1/audit/:sessionId", policy: "api-key-auth", returnsSessionData: true, description: "V1 audit session" },
  { method: "GET", path: "/v1/audit", policy: "api-key-auth", returnsSessionData: true, description: "V1 list audits" },

  { method: "GET", path: "/api/sessions/:id/output-bundle/export", policy: "admin-only", returnsSessionData: true, description: "Export output bundle (admin)" },
  { method: "GET", path: "/api/admin/memory/stats", policy: "admin-only", returnsSessionData: false, description: "Memory stats" },
  { method: "GET", path: "/api/admin/memory/user/:inviteCodeId", policy: "admin-only", returnsSessionData: false, description: "User memory" },
  { method: "GET", path: "/api/admin/sessions/:id/intelligence", policy: "admin-only", returnsSessionData: true, description: "Session intelligence" },
  { method: "POST", path: "/api/admin/sessions/:id/intelligence/analyze", policy: "admin-only", returnsSessionData: true, description: "Analyze session intelligence" },
  { method: "GET", path: "/api/admin/intelligence/ip/:ip", policy: "admin-only", returnsSessionData: true, description: "IP intelligence" },
  { method: "GET", path: "/api/admin/intelligence/batch", policy: "admin-only", returnsSessionData: true, description: "Batch intelligence" },
  { method: "GET", path: "/api/admin/sessions/:id/runtime-layers", policy: "admin-only", returnsSessionData: true, description: "Runtime layers" },
  { method: "GET", path: "/api/admin/sessions/:id/route-telemetry", policy: "admin-only", returnsSessionData: true, description: "Route telemetry" },
  { method: "GET", path: "/api/admin/sessions/:id/execution-trace", policy: "admin-only", returnsSessionData: true, description: "Execution trace" },
  { method: "GET", path: "/api/certificates/verify/:certificateHash", policy: "public-open", returnsSessionData: false, description: "Verify certificate" },
  { method: "GET", path: "/api/certificates/:sessionId", policy: "admin-only", returnsSessionData: true, description: "Get certificate (admin)" },
  { method: "GET", path: "/api/certificates/:sessionId/html", policy: "admin-only", returnsSessionData: true, description: "Certificate HTML (admin)" },
  { method: "GET", path: "/api/admin/certificates", policy: "admin-only", returnsSessionData: true, description: "List certificates" },
  { method: "GET", path: "/api/admin/sessions/:id/synthesized-report", policy: "admin-only", returnsSessionData: true, description: "Synthesized report" },
  { method: "GET", path: "/api/system/status", policy: "public-open", returnsSessionData: false, description: "System status" },
  { method: "POST", path: "/v1/webhooks/paypal", policy: "public-open", returnsSessionData: false, description: "PayPal webhook" },
  { method: "GET", path: "/api/admin/paypal-capture-attempts", policy: "admin-only", returnsSessionData: false, description: "List PayPal capture attempts (admin)" },
  { method: "POST", path: "/api/admin/paypal-capture-attempts/:id/retry", policy: "admin-only", returnsSessionData: false, description: "Manual retry PayPal capture attempt" },
  { method: "GET", path: "/api/admin/paypal/customers", policy: "admin-only", returnsSessionData: false, description: "PayPal customers" },
  { method: "GET", path: "/api/admin/billing/orgs", policy: "admin-only", returnsSessionData: false, description: "List billing orgs" },
  { method: "POST", path: "/api/admin/paypal/customers", policy: "admin-only", returnsSessionData: false, description: "Create PayPal customer" },
  { method: "DELETE", path: "/api/admin/paypal/customers/:id", policy: "admin-only", returnsSessionData: false, description: "Delete PayPal customer" },
  { method: "GET", path: "/api/admin/billing/orgs/:id", policy: "admin-only", returnsSessionData: false, description: "Get billing org" },
  { method: "GET", path: "/api/admin/paypal/status", policy: "admin-only", returnsSessionData: false, description: "PayPal status" },
  { method: "POST", path: "/api/admin/billing/orgs", policy: "admin-only", returnsSessionData: false, description: "Create billing org" },
  { method: "PATCH", path: "/api/admin/billing/orgs/:id", policy: "admin-only", returnsSessionData: false, description: "Update billing org" },
  { method: "GET", path: "/api/admin/billing/keys", policy: "admin-only", returnsSessionData: false, description: "List API keys" },
  { method: "POST", path: "/api/admin/billing/keys", policy: "admin-only", returnsSessionData: false, description: "Create API key" },
  { method: "POST", path: "/api/admin/billing/keys/:id/revoke", policy: "admin-only", returnsSessionData: false, description: "Revoke API key" },
  { method: "POST", path: "/api/admin/billing/orgs/:id/credits", policy: "admin-only", returnsSessionData: false, description: "Add org credits" },
  { method: "GET", path: "/api/admin/billing/events", policy: "admin-only", returnsSessionData: false, description: "Billing events" },
  { method: "GET", path: "/api/admin/billing/tiers", policy: "admin-only", returnsSessionData: false, description: "Billing tiers" },
  { method: "POST", path: "/api/admin/billing/tiers", policy: "admin-only", returnsSessionData: false, description: "Create billing tier" },
  { method: "GET", path: "/api/admin/billing/tier-costs", policy: "admin-only", returnsSessionData: false, description: "Tier costs" },
  { method: "POST", path: "/api/billing/subscribe", policy: "public-open", returnsSessionData: false, description: "Subscribe" },
  { method: "POST", path: "/api/billing/subscribe/capture", policy: "public-open", returnsSessionData: false, description: "Capture subscription" },
  { method: "POST", path: "/api/billing/accept-terms", policy: "public-open", returnsSessionData: false, description: "Accept billing terms" },
  { method: "GET", path: "/api/billing/subscription-status/:orgId", policy: "public-open", returnsSessionData: false, description: "Subscription status" },
  { method: "GET", path: "/api/admin/billing/org-subscriptions", policy: "admin-only", returnsSessionData: false, description: "Org subscriptions" },
  { method: "GET", path: "/api/admin/billing/subscription-plans", policy: "admin-only", returnsSessionData: false, description: "Subscription plans admin" },
  { method: "POST", path: "/api/admin/billing/subscription-plans", policy: "admin-only", returnsSessionData: false, description: "Create subscription plan" },
  { method: "PATCH", path: "/api/admin/billing/subscription-plans/:id", policy: "admin-only", returnsSessionData: false, description: "Update subscription plan" },
  { method: "GET", path: "/api/admin/cross-run-patterns", policy: "admin-only", returnsSessionData: true, description: "Cross-run patterns" },
  { method: "GET", path: "/api/admin/cross-run-patterns/summary", policy: "admin-only", returnsSessionData: true, description: "Cross-run patterns summary" },
  { method: "GET", path: "/api/admin/cross-run-patterns/:id", policy: "admin-only", returnsSessionData: true, description: "Get cross-run pattern" },
  { method: "PATCH", path: "/api/admin/cross-run-patterns/:id", policy: "admin-only", returnsSessionData: false, description: "Update cross-run pattern" },
  { method: "GET", path: "/api/admin/sessions/:id/cross-run-notes", policy: "admin-only", returnsSessionData: true, description: "Cross-run notes" },
  { method: "GET", path: "/api/admin/resolver-metrics", policy: "admin-only", returnsSessionData: false, description: "Resolver telemetry counters" },
  { method: "POST", path: "/api/admin/resolver-metrics/reset", policy: "admin-only", returnsSessionData: false, description: "Reset resolver telemetry counters" },
  { method: "POST", path: "/api/admin/deploy-hook", policy: "admin-only", returnsSessionData: false, description: "Trigger post-deploy benchmark (deploy secret)" },
  { method: "GET", path: "/api/admin/deploy-hook/latest", policy: "admin-only", returnsSessionData: false, description: "Latest post-deploy benchmark run" },
  { method: "GET", path: "/api/admin/deploy-hook/runs", policy: "admin-only", returnsSessionData: false, description: "Post-deploy benchmark run history" },

  // Task #2906 — routes discovered by the runtime inventory audit and the
  // source-level parity contract.  Keeping these routes explicit is security
  // critical: public-serialized endpoints are the only public endpoints whose
  // response bodies are intercepted by publicResponseLeakGuard.
  { method: "GET", path: "/api/admin/feature-flags", policy: "admin-only", returnsSessionData: false, description: "Runtime feature flag diagnostics" },
  { method: "GET", path: "/api/admin/runtime-attribution", policy: "admin-only", returnsSessionData: true, description: "Runtime provider/model attribution records" },
  { method: "GET", path: "/api/admin/runtime-diagnostics", policy: "admin-only", returnsSessionData: true, description: "Runtime parity and provider diagnostics" },
  { method: "GET", path: "/api/admin/falsifiability/ledger", policy: "admin-only", returnsSessionData: true, description: "Falsifiability accuracy ledger" },
  { method: "GET", path: "/api/admin/falsifiability/run/:runId", policy: "admin-only", returnsSessionData: true, description: "Per-run falsifiability records" },
  { method: "GET", path: "/api/admin/sessions/delivery-tiers", policy: "admin-only", returnsSessionData: true, description: "Session delivery-tier assessments" },
  { method: "GET", path: "/api/admin/sessions/:id/audit-trace", policy: "admin-only", returnsSessionData: true, description: "Canonical session governance audit trace" },
  { method: "GET", path: "/api/admin/sessions/:id/output-provenance", policy: "admin-only", returnsSessionData: true, description: "Canonical output publication provenance" },
  { method: "GET", path: "/api/admin/sessions/:id/grounding-sources", policy: "admin-only", returnsSessionData: true, description: "Session grounding sources and citations" },
  { method: "GET", path: "/api/admin/ades-monitor", policy: "admin-only", returnsSessionData: true, description: "ADES runtime monitoring data" },
  { method: "POST", path: "/api/admin/sessions/:id/retry-synthesis", policy: "admin-only", returnsSessionData: true, description: "Admin synthesis retry" },
  { method: "POST", path: "/api/sessions/:id/retry-synthesis", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized synthesis retry" },
  { method: "POST", path: "/api/sessions/:id/baseline/retry", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized baseline retry" },
  { method: "GET", path: "/api/sessions/:id/stream", policy: "admin-only", returnsSessionData: true, description: "Admin session status event stream" },
  { method: "POST", path: "/api/sessions/:id/clarify", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized session clarification" },
  { method: "GET", path: "/api/admin/dashboard", policy: "admin-only", returnsSessionData: true, description: "Administrative dashboard" },
  { method: "GET", path: "/api/admin/tone-codes/summary", policy: "admin-only", returnsSessionData: true, description: "Tone-code aggregate summary" },
  { method: "GET", path: "/api/admin/sessions", policy: "admin-only", returnsSessionData: true, description: "Administrative session listing" },
  { method: "GET", path: "/api/admin/publication-invariant-check", policy: "admin-only", returnsSessionData: true, description: "Publication invariant diagnostics" },
  { method: "GET", path: "/api/admin/final-answer/metrics", policy: "admin-only", returnsSessionData: true, description: "Final-answer quality metrics" },
  { method: "GET", path: "/api/admin/classifier-health", policy: "admin-only", returnsSessionData: true, description: "Classifier health diagnostics" },
  { method: "GET", path: "/api/diagnostics/version", policy: "public-open", returnsSessionData: false, description: "Public build version diagnostic" },
  { method: "POST", path: "/api/admin/qa/persona-batch", policy: "admin-only", returnsSessionData: true, description: "Administrative persona QA batch" },
  { method: "GET", path: "/api/sessions/:id/public-response", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized canonical public response" },
  { method: "GET", path: "/api/sessions/:id/output-provenance", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized immutable publication provenance" },
  { method: "GET", path: "/api/sessions/:id/phase-models", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized phase model attribution" },
  { method: "GET", path: "/api/sessions/:id/canary-diagnostics", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized canary diagnostics" },
  { method: "GET", path: "/api/sessions/:id/artifact.txt", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized text artifact export" },
  { method: "GET", path: "/api/sessions/:id/artifact.pdf", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized PDF artifact export" },
  { method: "GET", path: "/api/sessions/:id/trustworthiness", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized trustworthiness summary" },
  { method: "GET", path: "/api/sessions/:id/comparison", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized baseline comparison" },
  { method: "GET", path: "/api/session/:id/final-output", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized immutable terminal output" },
  { method: "POST", path: "/api/admin/session/:id/snapshot-correction", policy: "admin-only", returnsSessionData: true, description: "Administrative terminal snapshot correction" },
  { method: "GET", path: "/api/session/:id/snapshot-ready", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized terminal snapshot readiness" },
  { method: "GET", path: "/api/public/referral/:slug", policy: "public-open", returnsSessionData: false, description: "Public referral lookup" },
  { method: "GET", path: "/api/public/rewards", policy: "public-open", returnsSessionData: false, description: "Public rewards configuration" },
  { method: "POST", path: "/api/public/outcome-feedback", policy: "public-serialized", returnsSessionData: false, description: "Submit session outcome feedback" },
  { method: "GET", path: "/api/public/outcome-feedback/:sessionId", policy: "public-serialized", returnsSessionData: true, description: "Read owner-authorized session outcome feedback" },
  { method: "GET", path: "/api/public/outcome-accuracy", policy: "public-open", returnsSessionData: false, description: "Public aggregate outcome accuracy" },
  { method: "POST", path: "/api/public/report", policy: "public-serialized", returnsSessionData: true, description: "Generate public session report" },
  { method: "GET", path: "/api/public/sessions/:id/live-input-flags", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized live-input flags" },
  { method: "PATCH", path: "/api/public/active-session/notify-email", policy: "public-serialized", returnsSessionData: false, description: "Update active-session notification email" },
  { method: "GET", path: "/api/public/throttle-status", policy: "public-open", returnsSessionData: false, description: "Public throttle status" },
  { method: "GET", path: "/api/public/provider-defaults", policy: "public-open", returnsSessionData: false, description: "Public provider defaults" },
  { method: "GET", path: "/api/public/active-session", policy: "public-serialized", returnsSessionData: true, description: "Current owner-authorized active session" },
  { method: "POST", path: "/api/public/prepare-new-run", policy: "public-serialized", returnsSessionData: true, description: "Prepare a new owner-authorized run" },
  { method: "GET", path: "/api/public/account/balance", policy: "public-serialized", returnsSessionData: false, description: "Authenticated account balance" },
  { method: "GET", path: "/api/public/credit-packs", policy: "public-open", returnsSessionData: false, description: "Public credit-pack catalog" },
  { method: "POST", path: "/api/public/live-input-analyze", policy: "public-serialized", returnsSessionData: true, description: "Analyze live user input" },
  { method: "POST", path: "/api/public/live-input-telemetry", policy: "public-open", returnsSessionData: false, description: "Submit live-input telemetry" },
  { method: "GET", path: "/api/admin/live-input-telemetry", policy: "admin-only", returnsSessionData: true, description: "Administrative live-input telemetry aggregate" },
  { method: "GET", path: "/api/admin/coalescer-metrics", policy: "admin-only", returnsSessionData: false, description: "Provider coalescer metrics" },
  { method: "POST", path: "/api/admin/coalescer-metrics/reset", policy: "admin-only", returnsSessionData: false, description: "Reset provider coalescer metrics" },
  { method: "GET", path: "/api/admin/failure-patterns", policy: "admin-only", returnsSessionData: true, description: "Benchmark failure-pattern report" },
  { method: "POST", path: "/api/public/upload-document", policy: "public-serialized", returnsSessionData: true, description: "Upload a document for the active session" },
  { method: "POST", path: "/api/public/pre-scan", policy: "public-serialized", returnsSessionData: true, description: "Pre-scan user input" },
  { method: "POST", path: "/api/public/session/:id/reproduce-baseline", policy: "public-serialized", returnsSessionData: true, description: "Owner-authorized baseline reproduction" },
  { method: "GET", path: "/api/public/v/:verificationId", policy: "public-open", returnsSessionData: false, description: "Public verification page data" },
  { method: "GET", path: "/api/og/v/:verificationIdWithExt", policy: "public-open", returnsSessionData: false, description: "Public verification OpenGraph image" },
  { method: "PATCH", path: "/api/public/sessions/:id/visibility", policy: "public-serialized", returnsSessionData: true, description: "Update owner-authorized session visibility" },
  { method: "GET", path: "/api/public/account/visibility", policy: "public-serialized", returnsSessionData: false, description: "Read authenticated account visibility" },
  { method: "PATCH", path: "/api/public/account/visibility", policy: "public-serialized", returnsSessionData: false, description: "Update authenticated account visibility" },
  { method: "GET", path: "/api/admin/patent/files", policy: "admin-only", returnsSessionData: false, description: "Administrative patent file listing" },
  { method: "GET", path: "/api/admin/patent/files/content", policy: "admin-only", returnsSessionData: false, description: "Administrative patent file content" },
  { method: "GET", path: "/api/admin/patent/change-logs", policy: "admin-only", returnsSessionData: false, description: "Administrative patent change logs" },
  { method: "POST", path: "/api/admin/patent/change-logs", policy: "admin-only", returnsSessionData: false, description: "Create patent change log" },
  { method: "PATCH", path: "/api/admin/patent/change-logs/:id", policy: "admin-only", returnsSessionData: false, description: "Update patent change log" },
  { method: "DELETE", path: "/api/admin/patent/change-logs/:id", policy: "admin-only", returnsSessionData: false, description: "Delete patent change log" },
  { method: "GET", path: "/api/public/nda/:code", policy: "public-open", returnsSessionData: false, description: "Public NDA agreement lookup" },
  { method: "POST", path: "/api/public/nda/accept", policy: "public-open", returnsSessionData: false, description: "Accept public NDA agreement" },
  { method: "GET", path: "/api/admin/nda/agreements", policy: "admin-only", returnsSessionData: false, description: "Administrative NDA agreement listing" },
  { method: "POST", path: "/api/admin/nda/agreements", policy: "admin-only", returnsSessionData: false, description: "Create NDA agreement" },
  { method: "PATCH", path: "/api/admin/nda/agreements/:id/active", policy: "admin-only", returnsSessionData: false, description: "Activate or deactivate NDA agreement" },
  { method: "POST", path: "/api/auth/sensitive-op-challenge", policy: "public-open", returnsSessionData: false, description: "Authenticated sensitive-operation challenge" },
  { method: "POST", path: "/api/admin/report/verify-password", policy: "admin-only", returnsSessionData: false, description: "Verify admin password for report access" },
];

function normalizeConcretePath(path: string): string {
  return path
    .split("?")[0]
    .replace(/\/+$/, "") || "/";
}

function routePatternMatches(pattern: string, concretePath: string): boolean {
  const patternSegments = normalizeConcretePath(pattern).split("/");
  const concreteSegments = normalizeConcretePath(concretePath).split("/");
  if (patternSegments.length !== concreteSegments.length) return false;
  return patternSegments.every((segment, index) =>
    segment.startsWith(":") || segment === concreteSegments[index]
  );
}

export function findRouteInventoryEntry(method: string, path: string): RouteInventoryEntry | null {
  const normalizedMethod = method.toUpperCase();
  const normalizedPath = normalizeConcretePath(path);
  const methodEntries = ROUTE_INVENTORY.filter(entry => entry.method === normalizedMethod);

  const exact = methodEntries.find(entry => normalizeConcretePath(entry.path) === normalizedPath);
  if (exact) return exact;

  const candidates = methodEntries.filter(entry => routePatternMatches(entry.path, normalizedPath));
  candidates.sort((left, right) => {
    const leftStatic = left.path.split("/").filter(segment => segment && !segment.startsWith(":")).length;
    const rightStatic = right.path.split("/").filter(segment => segment && !segment.startsWith(":")).length;
    return rightStatic - leftStatic;
  });
  return candidates[0] ?? null;
}

export function getRoutePolicy(method: string, path: string): RouteAccessPolicy | null {
  return findRouteInventoryEntry(method, path)?.policy ?? null;
}

export function isAdminOnlyRoute(method: string, path: string): boolean {
  return getRoutePolicy(method, path) === "admin-only";
}

export function getUnmappedRoutes(registeredRoutes: Array<{ method: string; path: string }>): Array<{ method: string; path: string }> {
  return registeredRoutes.filter(route => findRouteInventoryEntry(route.method, route.path) === null);
}

export interface RouteInventoryAuditReport {
  registeredRoutes: Array<{ method: string; path: string }>;
  unmappedRoutes: Array<{ method: string; path: string }>;
  duplicateInventoryKeys: string[];
  passed: boolean;
}

interface ExpressRouteLayer {
  route?: {
    path: string | string[];
    methods: Record<string, boolean>;
  };
}

interface ExpressRouterLike {
  stack?: ExpressRouteLayer[];
}

/**
 * Enumerate API routes from the live Express stack.  This is deliberately
 * side-effect free so predeploy tests can exercise the same logic used at
 * boot.  Mounted routers are flattened by Express before they appear in the
 * application stack used by this service.
 */
export function collectRegisteredApiRoutes(app: import("express").Application): Array<{ method: string; path: string }> {
  const appRecord = app as unknown as Record<string, ExpressRouterLike | undefined>;
  const router = appRecord.router ?? appRecord._router;
  if (!router?.stack) return [];

  const routes: Array<{ method: string; path: string }> = [];
  const supportedMethods = ["get", "post", "put", "patch", "delete"] as const;
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
    for (const routePath of paths) {
      if (typeof routePath !== "string") continue;
      if (!routePath.startsWith("/api/") && !routePath.startsWith("/v1/")) continue;
      for (const method of supportedMethods) {
        if (layer.route.methods[method]) {
          routes.push({ method: method.toUpperCase(), path: routePath });
        }
      }
    }
  }

  return routes.sort((a, b) => `${a.method}:${a.path}`.localeCompare(`${b.method}:${b.path}`));
}

export function auditRouteInventory(
  app: import("express").Application,
  options: { strict?: boolean; logger?: Pick<Console, "warn" | "error"> } = {},
): RouteInventoryAuditReport {
  const logger = options.logger ?? console;
  const registeredRoutes = collectRegisteredApiRoutes(app);
  const unmappedRoutes = getUnmappedRoutes(registeredRoutes);

  const seen = new Set<string>();
  const duplicateInventoryKeys: string[] = [];
  for (const entry of ROUTE_INVENTORY) {
    const key = `${entry.method}:${entry.path}`;
    if (seen.has(key)) duplicateInventoryKeys.push(key);
    seen.add(key);
  }

  const report: RouteInventoryAuditReport = {
    registeredRoutes,
    unmappedRoutes,
    duplicateInventoryKeys,
    passed: unmappedRoutes.length === 0 && duplicateInventoryKeys.length === 0,
  };

  if (!report.passed) {
    for (const route of unmappedRoutes) {
      logger.error(`[BOOT] Route not in inventory: ${route.method} ${route.path} — add it to route-inventory.ts before deployment`);
    }
    for (const key of duplicateInventoryKeys) {
      logger.error(`[BOOT] Duplicate route inventory key: ${key}`);
    }
    if (options.strict) {
      const summary = [
        unmappedRoutes.length ? `${unmappedRoutes.length} unmapped API route(s)` : null,
        duplicateInventoryKeys.length ? `${duplicateInventoryKeys.length} duplicate inventory key(s)` : null,
      ].filter(Boolean).join(", ");
      throw new Error(`Route inventory parity check failed: ${summary}`);
    }
  }

  return report;
}

/** Backward-compatible export used by server/index.ts. */
export function auditAdminRouteInventory(app: import("express").Application): RouteInventoryAuditReport {
  const strict = process.env.ROUTE_INVENTORY_STRICT === "1" || process.env.NODE_ENV === "production";
  return auditRouteInventory(app, { strict });
}
