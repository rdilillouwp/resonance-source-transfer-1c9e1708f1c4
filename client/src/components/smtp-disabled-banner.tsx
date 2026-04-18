import { useQuery } from "@tanstack/react-query";
import { MailWarning } from "lucide-react";

interface HealthResponse {
  status?: string;
  services?: {
    smtp?: {
      configured?: boolean;
      status?: string;
      impact?: string | null;
    };
  };
}

export function SmtpDisabledBanner() {
  const { data } = useQuery<HealthResponse>({
    queryKey: ["/v1/health"],
    queryFn: async () => {
      const res = await fetch("/v1/health");
      if (!res.ok) throw new Error("health check failed");
      return res.json();
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });

  const smtp = data?.services?.smtp;
  if (!smtp || smtp.configured !== false) return null;

  return (
    <div
      className="flex items-center gap-2 px-4 py-2 text-xs"
      data-testid="banner-smtp-disabled"
      style={{
        background: "rgba(245,158,11,0.08)",
        borderBottom: "1px solid rgba(245,158,11,0.20)",
        color: "rgba(252,211,77,0.95)",
      }}
    >
      <MailWarning className="w-3.5 h-3.5 shrink-0" />
      <span className="font-mono tracking-[0.04em]">
        SMTP not configured — completion, start, stuck-session, and clarification emails will not be sent.
        Set <code className="px-1 rounded bg-amber-500/15">SMTP_HOST</code>,{" "}
        <code className="px-1 rounded bg-amber-500/15">SMTP_USER</code>, and{" "}
        <code className="px-1 rounded bg-amber-500/15">SMTP_PASS</code> to enable. Per-skip rows are written to audit logs (action <code className="px-1 rounded bg-amber-500/15">email_send_skipped</code>).
      </span>
    </div>
  );
}
