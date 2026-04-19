import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

interface ThrottleStatus {
  active: number;
  queued: number;
  max: number;
}

interface QueuePositionNoticeProps {
  enabled?: boolean;
  className?: string;
}

export function QueuePositionNotice({ enabled = true, className }: QueuePositionNoticeProps) {
  const { data } = useQuery<ThrottleStatus | null>({
    queryKey: ["/api/public/throttle-status"],
    queryFn: async () => {
      const res = await fetch("/api/public/throttle-status", { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
    enabled,
    refetchInterval: 5000,
    retry: 1,
    staleTime: 0,
  });

  if (!data || data.queued <= 0) return null;

  const others = data.queued;
  const message =
    others === 1
      ? "High demand right now — 1 run ahead of yours. Resuming shortly…"
      : `High demand right now — ${others} runs ahead of yours. Resuming shortly…`;

  return (
    <div
      data-testid="notice-queue-position"
      className={
        "flex items-center gap-2 rounded-md border border-cyan-500/30 bg-cyan-500/5 px-3 py-2 text-xs text-cyan-200 " +
        (className ?? "")
      }
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
      <span data-testid="text-queue-position">{message}</span>
    </div>
  );
}
