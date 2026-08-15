import { useQuery } from "@tanstack/react-query";

interface HealthStatus {
  level: "operational" | "degraded" | "down";
  message: string;
}

const STATUS_CONFIG = {
  operational: {
    color: "#2DD4D8",
    bg: "rgba(45,212,216,0.06)",
    border: "rgba(45,212,216,0.12)",
    glow: "rgba(45,212,216,0.4)",
    label: "All Systems Operational",
  },
  degraded: {
    color: "#f59e0b",
    bg: "rgba(245,158,11,0.06)",
    border: "rgba(245,158,11,0.12)",
    glow: "rgba(245,158,11,0.4)",
    label: "Degraded Performance",
  },
  down: {
    color: "#ef4444",
    bg: "rgba(239,68,68,0.06)",
    border: "rgba(239,68,68,0.12)",
    glow: "rgba(239,68,68,0.4)",
    label: "System Issues Detected",
  },
};

export function SystemStatusBar() {
  const { data: health } = useQuery<HealthStatus>({
    queryKey: ["/api/system-health-status"],
    queryFn: async () => {
      try {
        const res = await fetch("/v1/health");
        if (res.ok) {
          const data = await res.json();
          const smtp = data?.services?.smtp;
          if (data.status === "healthy") {
            return { level: "operational" as const, message: "All Systems Operational" };
          }
          if (data.status === "degraded" && smtp && smtp.configured === false) {
            return { level: "degraded" as const, message: "Email Notifications Disabled" };
          }
          return { level: "degraded" as const, message: data.status || "Degraded Performance" };
        }
        return { level: "degraded" as const, message: "Unable to verify system status" };
      } catch {
        return { level: "degraded" as const, message: "Unable to verify system status" };
      }
    },
    staleTime: 60000,
    refetchInterval: 60000,
    retry: false,
  });

  const level = health?.level ?? "operational";
  const config = STATUS_CONFIG[level];

  return (
    <div
      className="flex items-center justify-center gap-2 px-3 py-1 shrink-0"
      data-testid="status-bar-system-health"
      style={{
        background: config.bg,
        borderBottom: `1px solid ${config.border}`,
      }}
    >
      <div
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{
          background: config.color,
          boxShadow: `0 0 6px ${config.glow}`,
        }}
      />
      <span
        className="text-[10px] font-mono uppercase tracking-[0.18em] font-semibold"
        style={{ color: config.color }}
      >
        {health?.message ?? config.label}
      </span>
    </div>
  );
}
