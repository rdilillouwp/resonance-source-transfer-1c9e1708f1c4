import { useQuery } from "@tanstack/react-query";
import type { PublicResponse } from "@shared/canonical-types";
import type { ArtifactDocument } from "@shared/artifact-contract";

/**
 * Frontend feature-flag detection for the new PublicResponse path
 * (task #775). The endpoint returns 404 while the server-side
 * `PUBLIC_RESPONSE_V2` flag is OFF, so callers transparently fall back to
 * the legacy renderer when the query lands without data.
 */
export function usePublicResponse(sessionId: number | null | undefined) {
  return useQuery<{ publicResponse: PublicResponse; artifactDocument?: ArtifactDocument | null } | null>({
    queryKey: ["/api/sessions", sessionId, "public-response"],
    queryFn: async () => {
      if (sessionId == null || Number.isNaN(sessionId)) return null;
      const res = await fetch(`/api/sessions/${sessionId}/public-response`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`public-response fetch failed: ${res.status}`);
      return res.json();
    },
    enabled: sessionId != null && !Number.isNaN(sessionId),
    retry: 2,
    staleTime: 30_000,
  });
}
