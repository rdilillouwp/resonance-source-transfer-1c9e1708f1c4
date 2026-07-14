import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { ArtifactGraph, SessionArtifact, ArtifactStatus, ArtifactProducer } from "./types";

// ── Task #2384 — Session Artifact Graph helper module ────────────────────────
//
// Pure functions operate directly on an ArtifactGraph value.  The AsyncLocalStorage-
// backed helpers (withArtifactGraphTracking / appendArtifactToCurrentGraph /
// updateArtifactStatusInCurrentGraph) mirror the receipt-collection pattern
// already used by the synthesis receipt store so inner pipeline functions can
// append nodes without threading the graph through every call-site parameter.
//
// IMMUTABILITY CONTRACT: `content` is sealed at creation; `updateArtifactStatus`
// only mutates `status` and `reason` — never `content`.

// ── AppendArtifactNode — argument shape for appendArtifact / appendArtifactToCurrentGraph

export interface AppendArtifactNode {
  sessionId?: number;
  parentArtifactId?: string | null;
  producer: ArtifactProducer;
  content: string;
  status: ArtifactStatus;
  reason?: string | null;
  planId: string;
}

// ── Pure helper functions ─────────────────────────────────────────────────────

/**
 * Create a new, empty artifact graph for the given session.
 */
export function createArtifactGraph(sessionId: number): ArtifactGraph {
  return { sessionId, artifacts: [] };
}

/**
 * Append a new artifact node to `graph` and return its assigned `artifactId`.
 * Content is immutable after this call — only `status` and `reason` may change.
 */
export function appendArtifact(graph: ArtifactGraph, node: AppendArtifactNode): string {
  const artifactId = randomUUID();
  const artifact: SessionArtifact = {
    artifactId,
    sessionId: node.sessionId ?? graph.sessionId,
    parentArtifactId: node.parentArtifactId ?? null,
    producer: node.producer,
    content: node.content,
    status: node.status,
    reason: node.reason ?? null,
    planId: node.planId,
    createdAt: new Date().toISOString(),
  };
  graph.artifacts.push(artifact);
  return artifactId;
}

/**
 * Update the `status` (and optionally `reason`) of an existing artifact.
 * Content is never modified — the immutability contract is enforced here.
 * No-ops silently when `artifactId` is not found.
 */
export function updateArtifactStatus(
  graph: ArtifactGraph,
  artifactId: string,
  status: ArtifactStatus,
  reason?: string | null,
): void {
  const artifact = graph.artifacts.find(a => a.artifactId === artifactId);
  if (!artifact) return;
  artifact.status = status;
  if (reason !== undefined) {
    artifact.reason = reason;
  }
}

/**
 * Return all artifacts whose current `status` matches `status`.
 * Returns an empty array when no match is found.
 */
export function getArtifactsByStatus(graph: ArtifactGraph, status: ArtifactStatus): SessionArtifact[] {
  return graph.artifacts.filter(a => a.status === status);
}

/**
 * Look up a single artifact by its `artifactId`.
 * Returns `null` when not found.
 */
export function getArtifactById(graph: ArtifactGraph, artifactId: string): SessionArtifact | null {
  return graph.artifacts.find(a => a.artifactId === artifactId) ?? null;
}

/**
 * Return the full ancestor chain for the artifact identified by `artifactId`,
 * ordered root-first (oldest ancestor → requested artifact).
 *
 * Traverses `parentArtifactId` links upward, then reverses so callers always
 * receive [root, …, leaf].  Cycle-safe via a visited-set guard.
 *
 * Returns an empty array when `artifactId` is not found in `graph`.
 */
export function getArtifactLineage(graph: ArtifactGraph, artifactId: string): SessionArtifact[] {
  const lineage: SessionArtifact[] = [];
  const visited = new Set<string>();

  let current: SessionArtifact | null = getArtifactById(graph, artifactId);
  while (current && !visited.has(current.artifactId)) {
    visited.add(current.artifactId);
    lineage.unshift(current);
    current = current.parentArtifactId
      ? getArtifactById(graph, current.parentArtifactId)
      : null;
  }
  return lineage;
}

/**
 * Seal the graph at the current timestamp to signal that no further artifacts
 * will be appended (terminal state reached).  Idempotent.
 */
export function sealArtifactGraph(graph: ArtifactGraph): void {
  if (!graph.sealedAt) {
    graph.sealedAt = new Date().toISOString();
  }
}

// ── AsyncLocalStorage-backed in-context helpers ───────────────────────────────
//
// Usage pattern mirrors the synthesis receipt store (established in Task #856).
// Wrap the synthesis call in `withArtifactGraphTracking`; inner functions call
// `appendArtifactToCurrentGraph` / `updateArtifactStatusInCurrentGraph` without
// needing the graph threaded through every parameter.

type ArtifactGraphStore = { graph: ArtifactGraph };
const _artifactGraphStore = new AsyncLocalStorage<ArtifactGraphStore>();

/**
 * Run `fn` inside an AsyncLocalStorage context backed by a fresh ArtifactGraph
 * for `sessionId`.  Returns both the function result and the fully-populated graph.
 *
 * All `appendArtifactToCurrentGraph` / `updateArtifactStatusInCurrentGraph` calls
 * made inside `fn` (including nested async calls on the same logical thread) will
 * write into the same graph instance.
 */
export async function withArtifactGraphTracking<T>(
  sessionId: number,
  fn: () => Promise<T>,
): Promise<{ result: T; artifactGraph: ArtifactGraph }> {
  const graph = createArtifactGraph(sessionId);
  const result = await _artifactGraphStore.run({ graph }, fn);
  return { result, artifactGraph: graph };
}

/**
 * Append an artifact node to the graph of the current AsyncLocalStorage context.
 * Returns the new `artifactId`, or `null` when called outside a tracking context.
 *
 * No-op when no tracking context is active — safe to call unconditionally.
 */
export function appendArtifactToCurrentGraph(node: AppendArtifactNode): string | null {
  const store = _artifactGraphStore.getStore();
  if (!store) return null;
  return appendArtifact(store.graph, node);
}

/**
 * Update the status of an artifact in the current tracking context.
 * No-op when no tracking context is active or when `artifactId` is not found.
 */
export function updateArtifactStatusInCurrentGraph(
  artifactId: string,
  status: ArtifactStatus,
  reason?: string | null,
): void {
  const store = _artifactGraphStore.getStore();
  if (!store) return;
  updateArtifactStatus(store.graph, artifactId, status, reason);
}

/**
 * Return the ArtifactGraph from the current AsyncLocalStorage context, or `null`
 * when called outside a tracking context.  Read-only — prefer the pure helpers
 * for mutations.
 */
export function getCurrentArtifactGraph(): ArtifactGraph | null {
  return _artifactGraphStore.getStore()?.graph ?? null;
}
