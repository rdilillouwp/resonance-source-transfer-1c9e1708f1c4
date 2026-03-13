import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, BarChart3, CreditCard, Building2, TrendingUp, Clock } from "lucide-react";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import { format } from "date-fns";

type Org = {
  id: number;
  name: string;
  slug: string;
  planName: string;
  creditBalance: string;
  status: string;
  createdAt: string;
};

type BillingEvent = {
  id: number;
  orgId: number;
  eventType: string;
  amount: string;
  description: string | null;
  createdAt: string;
};

type OrgSortKey = "name" | "creditBalance" | "planName" | "status";
type EventSortKey = "eventType" | "amount" | "createdAt";

const orgComparators: Record<OrgSortKey, (a: Org, b: Org) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  creditBalance: (a, b) => parseFloat(a.creditBalance) - parseFloat(b.creditBalance),
  planName: (a, b) => a.planName.localeCompare(b.planName),
  status: (a, b) => a.status.localeCompare(b.status),
};

const eventComparators: Record<EventSortKey, (a: BillingEvent, b: BillingEvent) => number> = {
  eventType: (a, b) => a.eventType.localeCompare(b.eventType),
  amount: (a, b) => parseFloat(a.amount) - parseFloat(b.amount),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

const sortBtnClass = "text-[9px] font-mono text-white/25 uppercase cursor-pointer select-none hover:text-white/50 transition-colors whitespace-nowrap inline-flex items-center gap-1";

export default function BillingUsage() {
  const [selectedOrgId, setSelectedOrgId] = useState<number | null>(null);

  const { data: orgs = [], isLoading: orgsLoading } = useQuery<Org[]>({
    queryKey: ["/api/admin/billing/orgs"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/billing/orgs");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: events = [], isLoading: eventsLoading } = useQuery<BillingEvent[]>({
    queryKey: ["/api/admin/billing/events"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/billing/events");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: orgDetail } = useQuery<{ org: Org; keys: any[]; events: BillingEvent[]; ledger: any[] }>({
    queryKey: ["/api/admin/billing/orgs", selectedOrgId],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/billing/orgs/${selectedOrgId}`);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: selectedOrgId !== null,
  });

  const orgNameMap = new Map(orgs.map(o => [o.id, o.name]));

  const totalCredits = orgs.reduce((s, o) => s + parseFloat(o.creditBalance), 0);
  const totalEvents = events.length;

  const { sortedData: sortedOrgs, sortConfig: orgSort, toggleSort: toggleOrgSort } = useSortableTable<Org, OrgSortKey>(
    orgs, "creditBalance", "desc", orgComparators
  );

  const displayEvents = selectedOrgId !== null && orgDetail ? orgDetail.events : events;
  const { sortedData: sortedEvents, sortConfig: eventSort, toggleSort: toggleEventSort } = useSortableTable<BillingEvent, EventSortKey>(
    displayEvents, "createdAt", "desc", eventComparators
  );

  const isLoading = orgsLoading || eventsLoading;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <WolfPageHeader title="Usage & Billing" subtitle="Per-org credit balances, billing events, and ledger history" icon={BarChart3} />

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-accent" data-testid="loader-billing" /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-total-credits-balance">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-green-500/10 border border-green-500/20">
                  <CreditCard className="w-4 h-4 text-green-400" />
                </div>
                <div>
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Total Credits</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-green-400">{totalCredits.toFixed(2)}</p>
                </div>
              </CardContent>
            </Card>
            <Card className="glass-panel bg-gradient-to-br from-violet-500/10 to-transparent" data-testid="stat-org-count">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-violet-500/10 border border-violet-500/20">
                  <Building2 className="w-4 h-4 text-violet-400" />
                </div>
                <div>
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Organizations</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-white/90">{orgs.length}</p>
                </div>
              </CardContent>
            </Card>
            <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent" data-testid="stat-event-count">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-500/10 border border-amber-500/20">
                  <TrendingUp className="w-4 h-4 text-amber-400" />
                </div>
                <div>
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Billing Events</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-amber-400">{totalEvents}</p>
                </div>
              </CardContent>
            </Card>
            <Card className="glass-panel bg-gradient-to-br from-blue-500/10 to-transparent" data-testid="stat-active-orgs">
              <CardContent className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-blue-500/10 border border-blue-500/20">
                  <Clock className="w-4 h-4 text-blue-400" />
                </div>
                <div>
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Active Orgs</p>
                  <p className="text-2xl font-mono font-bold mt-0.5 text-blue-400">{orgs.filter(o => o.status === "active").length}</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="glass-panel overflow-hidden" data-testid="table-org-balances">
            <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-white/20" />
              <span className="text-sm font-mono text-white/60">Credit Balances by Organization</span>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[500px]">
                <div className="grid grid-cols-4 px-4 py-2 bg-black/30 border-b border-white/5">
                  <button className={sortBtnClass} onClick={() => toggleOrgSort("name")} data-testid="sort-balance-name">Org{sortIndicator("name", orgSort)}</button>
                  <button className={sortBtnClass} onClick={() => toggleOrgSort("planName")} data-testid="sort-balance-plan">Plan{sortIndicator("planName", orgSort)}</button>
                  <button className={sortBtnClass} onClick={() => toggleOrgSort("status")} data-testid="sort-balance-status">Status{sortIndicator("status", orgSort)}</button>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleOrgSort("creditBalance")} data-testid="sort-balance-credits">Credits{sortIndicator("creditBalance", orgSort)}</button>
                </div>
                {sortedOrgs.length === 0 ? (
                  <div className="flex flex-col items-center py-10 gap-2">
                    <Building2 className="w-6 h-6 text-white/8" />
                    <p className="text-sm text-white/20 font-mono">No organizations yet.</p>
                  </div>
                ) : sortedOrgs.map((org, i) => (
                  <div
                    key={org.id}
                    className={`grid grid-cols-4 px-4 py-2.5 border-b border-white/5 text-sm font-mono transition-colors cursor-pointer ${
                      selectedOrgId === org.id ? "bg-amber-500/[0.06] border-l-2 border-l-amber-500/40" : i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                    } hover:bg-white/[0.04]`}
                    onClick={() => setSelectedOrgId(selectedOrgId === org.id ? null : org.id)}
                    data-testid={`row-balance-${org.id}`}
                  >
                    <span className="text-white/70 font-bold">{org.name}</span>
                    <span className="text-white/30">{org.planName}</span>
                    <span>
                      <Badge variant="outline" className={`h-4 px-1.5 text-[8px] font-mono ${org.status === "active" ? "text-green-400 border-green-500/25" : "text-red-400 border-red-500/25"}`}>
                        {org.status.toUpperCase()}
                      </Badge>
                    </span>
                    <span className="text-green-400/80 text-right font-bold">{parseFloat(org.creditBalance).toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {selectedOrgId !== null && orgDetail && (
            <Card className="glass-panel overflow-hidden" data-testid="panel-org-ledger">
              <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-white/20" />
                <span className="text-sm font-mono text-white/60">Credits Ledger — {orgDetail.org.name}</span>
              </div>
              <CardContent className="p-0">
                {orgDetail.ledger.length === 0 ? (
                  <div className="flex flex-col items-center py-8 gap-2">
                    <p className="text-sm text-white/20 font-mono">No ledger entries yet.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/5">
                    {orgDetail.ledger.map((e: any) => (
                      <div key={e.id} className="flex items-center justify-between px-4 py-2.5 text-xs font-mono hover:bg-white/[0.03]" data-testid={`row-ledger-${e.id}`}>
                        <div className="flex items-center gap-3">
                          <span className="text-white/20">{format(new Date(e.createdAt), "MMM d HH:mm")}</span>
                          <span className="text-white/50">{e.reason}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={parseFloat(e.changeAmount) >= 0 ? "text-green-400/70" : "text-red-400/70"}>
                            {parseFloat(e.changeAmount) >= 0 ? "+" : ""}{parseFloat(e.changeAmount).toFixed(2)}
                          </span>
                          <span className="text-white/20">→ {parseFloat(e.balanceAfter).toFixed(2)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card className="glass-panel overflow-hidden" data-testid="table-billing-events">
            <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-white/20" />
              <span className="text-sm font-mono text-white/60">
                Billing Events Timeline{selectedOrgId !== null ? ` — ${orgNameMap.get(selectedOrgId) || ""}` : ""}
              </span>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[500px]">
                <div className="grid grid-cols-5 px-4 py-2 bg-black/30 border-b border-white/5">
                  <button className={sortBtnClass} onClick={() => toggleEventSort("createdAt")} data-testid="sort-event-date">Date{sortIndicator("createdAt", eventSort)}</button>
                  <span className={`${sortBtnClass} cursor-default`}>Org</span>
                  <button className={sortBtnClass} onClick={() => toggleEventSort("eventType")} data-testid="sort-event-type">Type{sortIndicator("eventType", eventSort)}</button>
                  <span className={`${sortBtnClass} cursor-default`}>Description</span>
                  <button className={`${sortBtnClass} justify-end`} onClick={() => toggleEventSort("amount")} data-testid="sort-event-amount">Amount{sortIndicator("amount", eventSort)}</button>
                </div>
                {sortedEvents.length === 0 ? (
                  <div className="flex flex-col items-center py-10 gap-2">
                    <TrendingUp className="w-6 h-6 text-white/8" />
                    <p className="text-sm text-white/20 font-mono">No billing events yet.</p>
                  </div>
                ) : sortedEvents.map((ev, i) => (
                  <div
                    key={ev.id}
                    className={`grid grid-cols-5 px-4 py-2.5 border-b border-white/5 text-xs font-mono transition-colors ${i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"} hover:bg-white/[0.04]`}
                    data-testid={`row-event-${ev.id}`}
                  >
                    <span className="text-white/30">{format(new Date(ev.createdAt), "MMM d HH:mm")}</span>
                    <span className="text-white/40">{orgNameMap.get(ev.orgId) || `#${ev.orgId}`}</span>
                    <span>
                      <Badge variant="outline" className="h-4 px-1 text-[7px] text-white/40 border-white/10">{ev.eventType}</Badge>
                    </span>
                    <span className="text-white/30 truncate">{ev.description || "—"}</span>
                    <span className={`text-right ${parseFloat(ev.amount) >= 0 ? "text-green-400/70" : "text-red-400/70"}`}>
                      {parseFloat(ev.amount) >= 0 ? "+" : ""}{parseFloat(ev.amount).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
