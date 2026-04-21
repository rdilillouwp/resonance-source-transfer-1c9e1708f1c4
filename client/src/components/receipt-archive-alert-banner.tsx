import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";

interface ReceiptArchiveAlertStatus {
  receiptArchive?: {
    alertActive?: boolean;
    consecutiveFailures?: number;
    alertThreshold?: number;
    lastError?: { at: string; message: string } | null;
    lastAlert?: {
      at: string;
      kind: "failure" | "recovery";
      consecutiveFailures: number;
      dispatched: boolean;
      reason?: string;
    } | null;
  };
}

export function ReceiptArchiveAlertBanner() {
  const { data } = useQuery<ReceiptArchiveAlertStatus>({
    queryKey: ["/api/system/status"],
    refetchInterval: 30_000,
    retry: false,
  });

  const ra = data?.receiptArchive;
  if (!ra?.alertActive) return null;

  const consecutive = ra.consecutiveFailures ?? 0;
  const threshold = ra.alertThreshold ?? 0;
  const lastErrorMessage = ra.lastError?.message ?? "(unknown error)";
  const lastErrorAt = ra.lastError?.at ? new Date(ra.lastError.at).toLocaleString() : null;
  const lastAlertAt = ra.lastAlert?.at ? new Date(ra.lastAlert.at).toLocaleString() : null;

  return (
    <div
      className="rounded-xl p-4 flex items-start gap-3"
      style={{
        background: "rgba(239,68,68,0.08)",
        border: "1px solid rgba(239,68,68,0.30)",
      }}
      data-testid="banner-receipt-archive-alert"
    >
      <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0 text-red-400" />
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="font-orbitron text-sm tracking-wider font-bold text-red-400"
            data-testid="text-receipt-archive-alert-title"
          >
            Audit-Log Archive Alarm
          </span>
          <span
            className="text-[10px] font-mono px-2 py-0.5 rounded uppercase tracking-wider bg-red-500/15 text-red-300 border border-red-500/30"
            data-testid="pill-receipt-archive-consecutive-failures"
          >
            {consecutive} consecutive failure{consecutive === 1 ? "" : "s"}
            {threshold > 0 ? ` / threshold ${threshold}` : ""}
          </span>
        </div>
        <div
          className="text-xs font-mono text-red-200/90 break-words"
          data-testid="text-receipt-archive-alert-message"
        >
          Last error{lastErrorAt ? ` (${lastErrorAt})` : ""}: {lastErrorMessage}
        </div>
        {lastAlertAt && (
          <div
            className="text-[11px] font-mono text-red-300/70"
            data-testid="text-receipt-archive-alert-dispatched"
          >
            Operator alert {ra.lastAlert?.dispatched ? "dispatched" : "attempted"} at {lastAlertAt}
            {ra.lastAlert?.reason ? ` — ${ra.lastAlert.reason}` : ""}
          </div>
        )}
      </div>
    </div>
  );
}
