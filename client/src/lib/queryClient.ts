import { QueryClient, QueryFunction } from "@tanstack/react-query";

export function getCsrfToken(): string | undefined {
  const match = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

export function adminFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const csrfToken = getCsrfToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
    ...(csrfToken ? { "x-csrf-token": csrfToken } : {}),
  };
  return fetch(url, { ...options, headers, credentials: "include" });
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const csrfToken = getCsrfToken();
  const headers: Record<string, string> = {
    ...(data ? { "Content-Type": "application/json" } : {}),
    ...(csrfToken ? { "x-csrf-token": csrfToken } : {}),
  };
  const res = await fetch(url, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

const ADMIN_FIELD_DENYLIST = new Set([
  "selectionTrace", "candidateConstraints", "discardedConstraints",
  "eliminationRounds", "winningCriterion", "validatorResults",
  "regenerationAttempts", "collapseRisk", "stabilityResult",
  "routeAuthoritySource", "auditLogger", "privateOutput",
  "rawPhaseOutput", "repairLog", "phaseOutputs", "overrideAuditTrail",
  "constraintSelection", "decisionState", "decisionStateAudit",
  "adminAuditData", "fullSynthesizedOutput", "selfCorrectionDetails",
  "hardlockDiagnostics", "compressionAudit", "scoringDetails",
  "monitoringSignal", "adaptiveIntelligence", "rawProtocolOutput",
]);

function stripAdminFieldsFromResponse(data: unknown): unknown {
  if (data === null || data === undefined || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map(stripAdminFieldsFromResponse);
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (!ADMIN_FIELD_DENYLIST.has(key)) {
      cleaned[key] = typeof value === "object" ? stripAdminFieldsFromResponse(value) : value;
    }
  }
  return cleaned;
}

function isAdminPath(url: string): boolean {
  return url.startsWith("/api/admin") || url.startsWith("admin");
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const url = queryKey.join("/") as string;

    const res = await fetch(url, { credentials: "include" });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    const json = await res.json();
    if (isAdminPath(url)) {
      return json;
    }
    return stripAdminFieldsFromResponse(json) as Awaited<ReturnType<QueryFunction<T>>>;
  };

export const ADMIN_QUERY_KEY_PREFIX = "admin" as const;
export const PUBLIC_QUERY_KEY_PREFIX = "public" as const;

export function adminQueryKey(...segments: string[]): string[] {
  return [ADMIN_QUERY_KEY_PREFIX, ...segments];
}

export function publicQueryKey(...segments: string[]): string[] {
  return [PUBLIC_QUERY_KEY_PREFIX, ...segments];
}

export function invalidateAdminQueries() {
  queryClient.invalidateQueries({ queryKey: [ADMIN_QUERY_KEY_PREFIX] });
}

export function clearAdminCache() {
  queryClient.removeQueries({ queryKey: [ADMIN_QUERY_KEY_PREFIX] });
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
