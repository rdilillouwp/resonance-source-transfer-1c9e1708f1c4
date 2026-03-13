import { useQuery } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { adminFetch } from "@/lib/queryClient";

export function useLogs(sessionId?: number) {
  return useQuery({
    queryKey: [api.logs.list.path, sessionId],
    queryFn: async () => {
      let url = api.logs.list.path;
      if (sessionId) {
        url += `?sessionId=${sessionId}`;
      }
      const res = await adminFetch(url);
      if (!res.ok) throw new Error("Failed to fetch logs");
      return api.logs.list.responses[200].parse(await res.json());
    },
  });
}
