import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl, type InsertProtocol } from "@shared/routes";

export function useProtocols() {
  return useQuery({
    queryKey: [api.protocols.list.path],
    queryFn: async () => {
      const res = await fetch(api.protocols.list.path, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch protocols");
      return api.protocols.list.responses[200].parse(await res.json());
    },
  });
}

export function useProtocol(id: number) {
  return useQuery({
    queryKey: [api.protocols.get.path, id],
    queryFn: async () => {
      const url = buildUrl(api.protocols.get.path, { id });
      const res = await fetch(url, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch protocol");
      return api.protocols.get.responses[200].parse(await res.json());
    },
    enabled: !!id,
  });
}

export function useCreateProtocol() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: InsertProtocol) => {
      const res = await fetch(api.protocols.create.path, {
        method: api.protocols.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!res.ok) {
        if (res.status === 400) {
          const error = api.protocols.create.responses[400].parse(await res.json());
          throw new Error(error.message);
        }
        throw new Error("Failed to create protocol");
      }
      return api.protocols.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.protocols.list.path] });
    },
  });
}
