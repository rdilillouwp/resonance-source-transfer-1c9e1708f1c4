import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminFetch, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Link } from "wouter";
import {
  Globe, Shield, AlertTriangle, Brain, Activity, ChevronDown, ChevronRight,
  Loader2, MapPin, Wifi, Server, Clock, Users, TrendingUp, Eye, RefreshCw, ExternalLink
} from "lucide-react";

interface IntelligenceData {
  sessionId: number;
  clientIp: string | null;
  inviteCodeId: number | null;
  ipIntelligence: {
    ip: string;
    city: string | null;
    region: string | null;
    country: string | null;
    countryCode: string | null;
    isp: string | null;
    org: string | null;
    asNumber: string | null;
    timezone: string | null;
    isVpn: boolean;
    isProxy: boolean;
    isHosting: boolean;
    lookupStatus: string;
  } | null;
  behavioralSummary: {
    totalSessions: number;
    completedSessions: number;
    failedSessions: number;
    hardlockedSessions: number;
    completionRate: number;
    hardlockRate: number;
    contentTypes: Record<string, number>;
    avgPhaseDepth: number;
    maxPhaseDepth: number;
    totalTokensConsumed: number;
    routeProfiles: Record<string, number>;
    activityTimeline: { date: string; count: number }[];
    firstSeen: string | null;
    lastSeen: string | null;
    relatedIps: string[];
    relatedInviteCodes: string[];
  } | null;
  riskScore: number | null;
  riskBreakdown: { category: string; score: number; flags: string[] }[] | null;
  psychProfile: {
    traits: string[];
    intentSignals: string[];
    redFlags: string[];
    summary: string;
    usagePattern: string;
  } | null;
  lastAnalyzedAt: string | null;
}

function RiskScoreBadge({ score }: { score: number }) {
  let color = "bg-green-950/40 text-green-400 border-green-500/30";
  let label = "LOW";
  if (score >= 70) { color = "bg-red-950/40 text-red-400 border-red-500/30"; label = "HIGH"; }
  else if (score >= 40) { color = "bg-yellow-950/40 text-yellow-400 border-yellow-500/30"; label = "MEDIUM"; }

  return (
    <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border ${color}`} data-testid="badge-risk-score">
      <Shield className="w-3.5 h-3.5" />
      <span className="font-mono font-bold text-sm">{score}</span>
      <span className="text-[10px] font-mono opacity-70">{label}</span>
    </div>
  );
}

function countryFlag(code: string | null): string {
  if (!code) return "🌐";
  return code
    .toUpperCase()
    .split("")
    .map(c => String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65))
    .join("");
}

export function UserIntelligencePanel({ sessionId }: { sessionId: number }) {
  const [isOpen, setIsOpen] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<IntelligenceData>({
    queryKey: ["/api/admin/sessions", sessionId, "intelligence"],
    queryFn: () => adminFetch(`/api/admin/sessions/${sessionId}/intelligence`).then(r => r.json()),
    enabled: isOpen,
  });

  const analyzeMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/admin/sessions/${sessionId}/intelligence/analyze`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sessions", sessionId, "intelligence"] });
    },
  });

  const ipIntel = data?.ipIntelligence;
  const behavior = data?.behavioralSummary;

  return (
    <Card className="glass-panel border-indigo-500/20" data-testid="card-user-intelligence">
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger asChild>
          <CardHeader className="py-3 px-4 cursor-pointer hover:bg-white/[0.02] transition-colors">
            <CardTitle className="text-sm font-medium flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-indigo-400" />
                <span>User Intelligence</span>
                {data?.riskScore != null && <RiskScoreBadge score={data.riskScore} />}
                {ipIntel && ipIntel.lookupStatus === "success" && (
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <span>{countryFlag(ipIntel.countryCode)}</span>
                    <span>{ipIntel.city || ipIntel.country}</span>
                    {ipIntel.isVpn && <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 border-yellow-500/40 text-yellow-400">VPN</Badge>}
                    {ipIntel.isHosting && <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 border-orange-500/40 text-orange-400">DC</Badge>}
                  </span>
                )}
              </div>
              {isOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
            </CardTitle>
          </CardHeader>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="px-4 pb-4 space-y-4">
            {isLoading ? (
              <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-indigo-400" /></div>
            ) : !data ? (
              <p className="text-xs text-muted-foreground text-center py-4">No intelligence data available</p>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <div className="text-xs text-muted-foreground">
                    {data.lastAnalyzedAt
                      ? `Last analyzed: ${new Date(data.lastAnalyzedAt).toLocaleString()}`
                      : "Not yet analyzed"}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs h-7 border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/10"
                    onClick={() => analyzeMutation.mutate()}
                    disabled={analyzeMutation.isPending}
                    data-testid="button-run-analysis"
                  >
                    {analyzeMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RefreshCw className="w-3 h-3 mr-1" />}
                    {data.riskScore != null ? "Re-analyze" : "Run AI Analysis"}
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <IpIntelSection ipIntel={ipIntel ?? null} clientIp={data.clientIp} />
                  <BehavioralSection behavior={behavior ?? null} />
                </div>

                {data.riskScore != null && data.riskBreakdown && (
                  <RiskBreakdownSection riskScore={data.riskScore} breakdown={data.riskBreakdown} />
                )}

                {data.psychProfile && (
                  <PsychProfileSection profile={data.psychProfile} />
                )}
              </>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function IpIntelSection({ ipIntel, clientIp }: { ipIntel: IntelligenceData["ipIntelligence"]; clientIp: string | null }) {
  return (
    <div className="space-y-2" data-testid="section-ip-intel">
      <h4 className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5">
        <Globe className="w-3 h-3" /> IP Intelligence
      </h4>
      <div className="bg-black/30 rounded-lg p-3 space-y-2 text-xs border border-border/30">
        <div className="flex justify-between">
          <span className="text-muted-foreground">IP</span>
          <span className="font-mono">{clientIp || "Unknown"}</span>
        </div>
        {ipIntel && ipIntel.lookupStatus === "success" ? (
          <>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Location</span>
              <span>{countryFlag(ipIntel.countryCode)} {ipIntel.city}, {ipIntel.region}, {ipIntel.country}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">ISP</span>
              <span className="text-right max-w-[200px] truncate">{ipIntel.isp}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Organization</span>
              <span className="text-right max-w-[200px] truncate">{ipIntel.org}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">AS</span>
              <span className="font-mono text-muted-foreground/80">{ipIntel.asNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Timezone</span>
              <span>{ipIntel.timezone}</span>
            </div>
            <div className="flex gap-2 pt-1">
              {ipIntel.isVpn && <Badge variant="outline" className="text-[10px] border-yellow-500/40 text-yellow-400">VPN/Proxy</Badge>}
              {ipIntel.isHosting && <Badge variant="outline" className="text-[10px] border-orange-500/40 text-orange-400">Datacenter</Badge>}
              {!ipIntel.isVpn && !ipIntel.isHosting && <Badge variant="outline" className="text-[10px] border-green-500/40 text-green-400">Residential</Badge>}
            </div>
          </>
        ) : ipIntel?.lookupStatus === "pending" ? (
          <p className="text-muted-foreground/60">Lookup pending...</p>
        ) : ipIntel?.lookupStatus === "failed" || ipIntel?.lookupStatus === "error" ? (
          <p className="text-muted-foreground/60">Lookup failed</p>
        ) : (
          <p className="text-muted-foreground/60">No IP data — click "Run AI Analysis" to fetch</p>
        )}
      </div>
    </div>
  );
}

function BehavioralSection({ behavior }: { behavior: IntelligenceData["behavioralSummary"] }) {
  if (!behavior) return null;
  return (
    <div className="space-y-2" data-testid="section-behavioral">
      <h4 className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5">
        <Activity className="w-3 h-3" /> Behavioral Profile
      </h4>
      <div className="bg-black/30 rounded-lg p-3 space-y-2 text-xs border border-border/30">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="text-muted-foreground block">Total Sessions</span>
            <span className="font-mono font-bold text-sm">{behavior.totalSessions}</span>
          </div>
          <div>
            <span className="text-muted-foreground block">Completion Rate</span>
            <span className="font-mono font-bold text-sm text-green-400">{behavior.completionRate}%</span>
          </div>
          <div>
            <span className="text-muted-foreground block">Hardlock Rate</span>
            <span className={`font-mono font-bold text-sm ${behavior.hardlockRate > 30 ? "text-red-400" : "text-muted-foreground"}`}>{behavior.hardlockRate}%</span>
          </div>
          <div>
            <span className="text-muted-foreground block">Avg Phase Depth</span>
            <span className="font-mono font-bold text-sm">{behavior.avgPhaseDepth}</span>
          </div>
        </div>
        <div className="flex justify-between pt-1 border-t border-border/20">
          <span className="text-muted-foreground">Tokens Used</span>
          <span className="font-mono">{behavior.totalTokensConsumed.toLocaleString()}</span>
        </div>
        {behavior.contentTypes && Object.keys(behavior.contentTypes).length > 0 && (
          <div className="pt-1">
            <span className="text-muted-foreground block mb-1">Content Types</span>
            <div className="flex gap-1 flex-wrap">
              {Object.entries(behavior.contentTypes).map(([type, count]) => (
                <Badge key={type} variant="outline" className="text-[10px]">{type}: {count}</Badge>
              ))}
            </div>
          </div>
        )}
        {behavior.firstSeen && (
          <div className="flex justify-between pt-1 border-t border-border/20">
            <span className="text-muted-foreground">First Seen</span>
            <span className="text-[10px]">{new Date(behavior.firstSeen).toLocaleDateString()}</span>
          </div>
        )}
        {behavior.lastSeen && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Last Seen</span>
            <span className="text-[10px]">{new Date(behavior.lastSeen).toLocaleDateString()}</span>
          </div>
        )}
        {behavior.relatedIps.length > 1 && (
          <div className="pt-1 border-t border-border/20">
            <span className="text-muted-foreground block mb-1">
              <Users className="w-3 h-3 inline mr-1" />Related IPs ({behavior.relatedIps.length})
            </span>
            <div className="flex gap-1 flex-wrap">
              {behavior.relatedIps.map(ip => (
                <Link key={ip} href={`/sessions?ip=${encodeURIComponent(ip)}`}>
                  <Badge variant="outline" className="text-[10px] font-mono cursor-pointer hover:bg-indigo-500/10 hover:border-indigo-400/40 transition-colors" data-testid={`link-ip-${ip}`}>
                    {ip}
                    <ExternalLink className="w-2.5 h-2.5 ml-1 opacity-50" />
                  </Badge>
                </Link>
              ))}
            </div>
          </div>
        )}
        {behavior.relatedInviteCodes.length > 0 && (
          <div className="pt-1 border-t border-border/20">
            <span className="text-muted-foreground block mb-1">
              <Users className="w-3 h-3 inline mr-1" />Related Invite Codes
            </span>
            <div className="flex gap-1 flex-wrap">
              {behavior.relatedInviteCodes.map(code => (
                <Badge key={code} variant="outline" className="text-[10px] font-mono" data-testid={`label-invite-${code}`}>
                  {code}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RiskBreakdownSection({ riskScore, breakdown }: { riskScore: number; breakdown: { category: string; score: number; flags: string[] }[] }) {
  return (
    <div className="space-y-2" data-testid="section-risk-breakdown">
      <h4 className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5">
        <AlertTriangle className="w-3 h-3" /> Risk Breakdown
      </h4>
      <div className="bg-black/30 rounded-lg p-3 space-y-3 border border-border/30">
        <div className="flex items-center gap-4">
          <RiskScoreBadge score={riskScore} />
          <div className="flex-1 h-2 bg-black/40 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${riskScore >= 70 ? "bg-red-500" : riskScore >= 40 ? "bg-yellow-500" : "bg-green-500"}`}
              style={{ width: `${riskScore}%` }}
            />
          </div>
        </div>
        <div className="space-y-2">
          {breakdown.map((cat, idx) => (
            <div key={idx} className="text-xs">
              <div className="flex justify-between items-center mb-1">
                <span className="font-mono text-muted-foreground capitalize">{cat.category.replace(/_/g, " ")}</span>
                <span className={`font-mono font-bold ${cat.score >= 50 ? "text-red-400" : cat.score >= 25 ? "text-yellow-400" : "text-green-400"}`}>{cat.score}</span>
              </div>
              {cat.flags.length > 0 && (
                <div className="flex flex-wrap gap-1 ml-2">
                  {cat.flags.map((flag, fi) => (
                    <span key={fi} className="text-[10px] px-1.5 py-0.5 bg-red-950/20 border border-red-900/20 rounded text-red-300/70">{flag}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PsychProfileSection({ profile }: { profile: NonNullable<IntelligenceData["psychProfile"]> }) {
  const patternColors: Record<string, string> = {
    genuine_use: "text-green-400 bg-green-950/30 border-green-500/30",
    testing_boundaries: "text-yellow-400 bg-yellow-950/30 border-yellow-500/30",
    systematic_probing: "text-red-400 bg-red-950/30 border-red-500/30",
    casual_exploration: "text-blue-400 bg-blue-950/30 border-blue-500/30",
    unknown: "text-muted-foreground bg-black/30 border-border/30",
  };

  return (
    <div className="space-y-2" data-testid="section-psych-profile">
      <h4 className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5">
        <Brain className="w-3 h-3" /> RESONANCE Psych Profile
      </h4>
      <div className="bg-black/30 rounded-lg p-3 space-y-3 border border-border/30">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-muted-foreground">Usage Pattern:</span>
          <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${patternColors[profile.usagePattern] || patternColors.unknown}`}>
            {profile.usagePattern.replace(/_/g, " ").toUpperCase()}
          </span>
        </div>

        <p className="text-xs text-foreground/80 leading-relaxed">{profile.summary}</p>

        {profile.traits.length > 0 && (
          <div>
            <span className="text-[10px] font-mono text-muted-foreground block mb-1">Key Traits</span>
            <div className="flex flex-wrap gap-1">
              {profile.traits.map((t, i) => (
                <Badge key={i} variant="outline" className="text-[10px] border-indigo-500/30 text-indigo-300">{t}</Badge>
              ))}
            </div>
          </div>
        )}

        {profile.intentSignals.length > 0 && (
          <div>
            <span className="text-[10px] font-mono text-muted-foreground block mb-1">Intent Signals</span>
            <div className="flex flex-wrap gap-1">
              {profile.intentSignals.map((s, i) => (
                <Badge key={i} variant="outline" className="text-[10px] border-blue-500/30 text-blue-300">{s}</Badge>
              ))}
            </div>
          </div>
        )}

        {profile.redFlags.length > 0 && (
          <div>
            <span className="text-[10px] font-mono text-muted-foreground block mb-1">Red Flags</span>
            <div className="flex flex-wrap gap-1">
              {profile.redFlags.map((f, i) => (
                <Badge key={i} variant="outline" className="text-[10px] border-red-500/30 text-red-300">{f}</Badge>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
