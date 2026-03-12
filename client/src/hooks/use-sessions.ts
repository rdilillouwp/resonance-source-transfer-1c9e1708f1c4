import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl, type CreateSessionRequest } from "@shared/routes";

export function useSessions() {
  return useQuery({
    queryKey: [api.sessions.list.path],
    queryFn: async () => {
      const res = await fetch(api.sessions.list.path, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch sessions");
      return api.sessions.list.responses[200].parse(await res.json());
    },
    refetchInterval: 5000,
  });
}

export function useSession(id: number) {
  return useQuery({
    queryKey: [api.sessions.get.path, id],
    queryFn: async () => {
      const url = buildUrl(api.sessions.get.path, { id });
      const res = await fetch(url, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch session");
      return api.sessions.get.responses[200].parse(await res.json());
    },
    enabled: !!id,
    refetchInterval: 3000,
  });
}

export function useCreateSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateSessionRequest) => {
      const res = await fetch(api.sessions.create.path, {
        method: api.sessions.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!res.ok) {
        if (res.status === 400) {
          const error = api.sessions.create.responses[400].parse(await res.json());
          throw new Error(error.message);
        }
        throw new Error("Failed to create session");
      }
      return api.sessions.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.sessions.list.path] });
    },
  });
}

export function useExecuteSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id: number; input?: string }) => {
      const url = buildUrl(api.sessions.execute.path, { id });
      const res = await fetch(url, {
        method: api.sessions.execute.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to execute phase");
      }
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: [api.sessions.get.path, variables.id] });
      queryClient.invalidateQueries({ queryKey: [api.sessions.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.logs.list.path] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", variables.id, "phases"] });
    },
  });
}

export function usePhaseExecutions(sessionId: number) {
  return useQuery({
    queryKey: ["/api/sessions", sessionId, "phases"],
    queryFn: async () => {
      const token = localStorage.getItem("resonance_admin_token");
      const headers: Record<string, string> = {};
      if (token) headers["X-Admin-Token"] = token;
      const res = await fetch(`/api/sessions/${sessionId}/phases`, { credentials: "include", headers });
      if (!res.ok) throw new Error("Failed to fetch phase executions");
      return res.json() as Promise<Array<{
        id: number;
        sessionId: number;
        phaseId: string;
        status: string;
        retries: number;
        createdAt: string;
        updatedAt: string;
      }>>;
    },
    enabled: !!sessionId,
    refetchInterval: 3000,
  });
}

// Re-export for convenience
export { api } from "@shared/routes";
