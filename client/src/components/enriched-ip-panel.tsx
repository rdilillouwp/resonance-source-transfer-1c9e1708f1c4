import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { DetailPanel, DetailSection, DetailField } from "@/components/detail-panel";
import { Link } from "wouter";
import { Loader2, Shield, AlertTriangle } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { format } from "date-fns";

interface EnrichedIpPanelProps {
  ip: string | null;
  onClose: () => void;
  displayName?: string;
}

interface IpDetailData {
  ip: string;
  accessCodes: string[];
  accessLabels: string[];
  sessions: {
    id: number;
    status: string;
    routeProfile: string | null;
    createdAt: string;
    updatedAt: string;
    accessCode: string | null;
    totalRetries: number;
    completedPhases: number;
    totalTokens: number;
  }[];
  summary: {
    totalSessions: number;
    completedCount: number;
    blockedCount: number;
    totalTokens: number;
    estimatedCostUsd: number;
    completionRate: number;
  };
  geo: {
    city: string | null;
    region: string | null;
    country: string | null;
    countryCode: string | null;
    isp: string | null;
    org: string | null;
    isVpn: boolean;
    isProxy: boolean;
    isHosting: boolean;
    timezone: string | null;
  } | null;
  ban: {
    offenseCount: number;
    isPermanent: boolean;
    bannedAt: string;
    updatedAt: string;
  } | null;
  accessRequests: {
    id: number;
    fullName: string | null;
    email: string | null;
    company: string | null;
    status: string;
    createdAt: string;
  }[];
}

function fmt(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}K` : String(n);
}

function fmtCost(n: number): string {
  return n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
}

function countryFlag(code: string | null): string {
  if (!code || code.length !== 2) return "";
  const upper = code.toUpperCase();
  return String.fromCodePoint(...[...upper].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
}

export function EnrichedIpPanel({ ip, onClose, displayName }: EnrichedIpPanelProps) {
  const { data, isLoading } = useQuery<IpDetailData>({
    queryKey: ["/api/admin/ip-detail", ip],
    queryFn: () => adminFetch(`/api/admin/ip-detail/${encodeURIComponent(ip!)}`).then(r => r.json()),
    enabled: !!ip,
    staleTime: 30_000,
  });

  const title = displayName || data?.accessLabels?.[0] || data?.accessCodes?.[0] || ip || "";
  const subtitle = ip ? `IP: ${ip}` : "";

  return (
    <DetailPanel open={!!ip} onClose={onClose} title={title} subtitle={subtitle}>
      {isLoading && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-5 h-5 animate-spin text-white/30" />
        </div>
      )}

      {data && (
        <>
          <DetailSection title="Identity">
            <DetailField label="IP Address" value={data.ip} />
            {data.accessCodes.length > 0 && (
              <DetailField label="Access Code(s)" value={data.accessCodes.join(", ")} color="text-cyan-400/80" />
            )}
            {data.accessLabels.length > 0 && (
              <DetailField label="Label(s)" value={data.accessLabels.join(", ")} />
            )}
            {data.accessRequests.length > 0 && (
              <>
                <DetailField label="Name" value={data.accessRequests[0].fullName} />
                <DetailField label="Email" value={data.accessRequests[0].email} />
                {data.accessRequests[0].company && (
                  <DetailField label="Company" value={data.accessRequests[0].company} />
                )}
              </>
            )}
          </DetailSection>

          {data.geo && (
            <DetailSection title="Location">
              <DetailField
                label="Location"
                value={[data.geo.city, data.geo.region, data.geo.country].filter(Boolean).join(", ") || null}
              />
              {data.geo.countryCode && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[10px] font-mono text-white/35 uppercase shrink-0">Country</span>
                  <span className="text-xs font-mono text-white/70 flex items-center gap-1.5">
                    <span className="text-base leading-none">{countryFlag(data.geo.countryCode)}</span>
                    {data.geo.country} ({data.geo.countryCode})
                  </span>
                </div>
              )}
              <DetailField label="ISP" value={data.geo.isp} />
              <DetailField label="Organization" value={data.geo.org} />
              <DetailField label="Timezone" value={data.geo.timezone} />
              {(data.geo.isVpn || data.geo.isProxy || data.geo.isHosting) && (
                <div className="flex items-center gap-2 pt-1">
                  <AlertTriangle className="w-3 h-3 text-amber-400/70" />
                  <span className="text-[10px] font-mono text-amber-400/70">
                    {[data.geo.isVpn && "VPN", data.geo.isProxy && "Proxy", data.geo.isHosting && "Hosting"].filter(Boolean).join(" · ")}
                  </span>
                </div>
              )}
            </DetailSection>
          )}

          <DetailSection title="Usage Summary">
            <DetailField label="Total Runs" value={data.summary.totalSessions} />
            <DetailField label="Completed" value={data.summary.completedCount} color="text-green-400/80" />
            <DetailField label="Blocked" value={data.summary.blockedCount} color={data.summary.blockedCount > 0 ? "text-red-400/80" : undefined} />
            <DetailField label="Completion Rate" value={`${data.summary.completionRate}%`} />
            <DetailField label="Total Tokens" value={fmt(data.summary.totalTokens)} />
            <DetailField label="Est. Cost" value={fmtCost(data.summary.estimatedCostUsd)} color="text-green-400/80" />
          </DetailSection>

          {data.ban && (
            <DetailSection title="Ban Status">
              <div className="flex items-center gap-2 pb-1">
                <Shield className="w-3.5 h-3.5 text-red-400/70" />
                <span className="text-xs font-mono text-red-400/70">
                  {data.ban.isPermanent ? "Permanently banned" : "Temporarily banned"}
                </span>
              </div>
              <DetailField label="Offenses" value={data.ban.offenseCount} />
              <DetailField label="Banned" value={format(new Date(data.ban.bannedAt), "MMM d, yyyy HH:mm")} />
            </DetailSection>
          )}

          {data.sessions.length > 0 && (
            <DetailSection title={`Run History (${data.sessions.length})`}>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {data.sessions.slice(0, 10).map(s => (
                  <Link key={s.id} href={`/sessions/${s.id}`}>
                    <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-white/5 cursor-pointer transition-colors" data-testid={`link-session-${s.id}`}>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-white/50">Run #{s.id}</span>
                        <StatusBadge status={s.status} />
                      </div>
                      <span className="text-[9px] font-mono text-white/30">
                        {format(new Date(s.createdAt), "MMM d, HH:mm")}
                      </span>
                    </div>
                  </Link>
                ))}
                {data.sessions.length > 10 && (
                  <p className="text-[9px] font-mono text-white/25 text-center pt-1">
                    +{data.sessions.length - 10} more runs
                  </p>
                )}
              </div>
            </DetailSection>
          )}

          <div className="pt-2 space-y-2">
            <Link href={`/audit-logs?ip=${encodeURIComponent(data.ip)}`}>
              <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-view-user-activity">
                View all activity for this user
              </button>
            </Link>
            <Link href={`/usage?ip=${encodeURIComponent(data.ip)}`}>
              <button className="w-full text-left text-xs font-mono px-3 py-2 rounded border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors" data-testid="button-view-user-usage">
                View usage breakdown
              </button>
            </Link>
          </div>
        </>
      )}
    </DetailPanel>
  );
}
