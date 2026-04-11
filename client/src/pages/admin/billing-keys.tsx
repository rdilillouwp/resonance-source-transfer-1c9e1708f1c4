import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { api } from "@shared/routes";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, KeyRound, Plus, Copy, Check, Ban, Shield } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import { format } from "date-fns";

type ApiKey = {
  id: number;
  orgId: number;
  keyHash: string;
  keyPrefix: string;
  label: string | null;
  scopes: string[];
  status: string;
  lastUsedAt: string | null;
  createdAt: string;
};

type Org = { id: number; name: string; slug: string };

type KeySortKey = "keyPrefix" | "label" | "status" | "createdAt";

const comparators: Record<KeySortKey, (a: ApiKey, b: ApiKey) => number> = {
  keyPrefix: (a, b) => a.keyPrefix.localeCompare(b.keyPrefix),
  label: (a, b) => (a.label ?? "").localeCompare(b.label ?? ""),
  status: (a, b) => a.status.localeCompare(b.status),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

const sortBtnClass = "text-xs font-mono text-white/55 uppercase cursor-pointer select-none hover:text-white/65 transition-colors whitespace-nowrap inline-flex items-center gap-1";
const inputCls = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2.5 text-sm font-mono text-white/70 placeholder:text-white/50 focus:outline-none focus:border-amber-500/30 transition-colors w-full";

export default function BillingKeys() {
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<number | "">("");
  const [label, setLabel] = useState("");
  const [newKeyPlaintext, setNewKeyPlaintext] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: orgs = [] } = useQuery<Org[]>({
    queryKey: [api.admin.billing.orgs.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.orgs.list.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: keys = [], isLoading, error } = useQuery<ApiKey[]>({
    queryKey: [api.admin.billing.keys.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.keys.list.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/billing/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: Number(selectedOrg), label: label.trim() || undefined }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({ message: "Failed" }));
        throw new Error(d.message);
      }
      return res.json();
    },
    onSuccess: (data: { key: ApiKey; plaintext: string }) => {
      queryClient.invalidateQueries({ queryKey: [api.admin.billing.keys.list.path] });
      setNewKeyPlaintext(data.plaintext);
      setLabel("");
      toast({ title: "API key created" });
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const revokeMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/billing/keys/${id}/revoke`, { method: "POST" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.admin.billing.keys.list.path] });
      toast({ title: "Key revoked" });
    },
    onError: () => toast({ title: "Error", description: "Failed to revoke key", variant: "destructive" }),
  });

  const handleCopy = async () => {
    if (!newKeyPlaintext) return;
    try {
      await navigator.clipboard.writeText(newKeyPlaintext);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };

  const { sortedData, sortConfig, toggleSort } = useSortableTable<ApiKey, KeySortKey>(
    keys, "createdAt", "desc", comparators
  );

  const orgNameMap = new Map(orgs.map(o => [o.id, o.name]));

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <WolfPageHeader title="API Keys" subtitle="Create and manage API keys for billing organizations" icon={KeyRound} />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <Card className="glass-panel bg-gradient-to-br from-violet-500/10 to-transparent" data-testid="stat-total-keys">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-violet-500/10 border border-violet-500/20">
              <KeyRound className="w-4 h-4 text-violet-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Total Keys</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-white/90">{keys.length}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-active-keys">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-green-500/10 border border-green-500/20">
              <Shield className="w-4 h-4 text-green-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Active</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-green-400">{keys.filter(k => k.status === "active").length}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="glass-panel bg-gradient-to-br from-red-500/10 to-transparent" data-testid="stat-revoked-keys">
          <CardContent className="p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-red-500/10 border border-red-500/20">
              <Ban className="w-4 h-4 text-red-400" />
            </div>
            <div>
              <p className="text-xs font-mono text-white/55 uppercase tracking-wider">Revoked</p>
              <p className="text-2xl font-mono font-bold mt-0.5 text-red-400">{keys.filter(k => k.status === "revoked").length}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs font-mono text-white/55 uppercase tracking-widest">{keys.length} key{keys.length !== 1 ? "s" : ""}</span>
        <Button size="sm" className="font-mono text-xs gap-1.5" onClick={() => { setShowCreate(!showCreate); setNewKeyPlaintext(null); }} data-testid="button-toggle-create-key">
          <Plus className="w-3.5 h-3.5" />{showCreate ? "Cancel" : "New Key"}
        </Button>
      </div>

      {showCreate && (
        <Card className="glass-panel" data-testid="panel-create-key">
          <CardContent className="p-5 space-y-3">
            {newKeyPlaintext ? (
              <div className="space-y-3" data-testid="panel-new-key-plaintext">
                <div className="text-xs font-mono text-amber-400/70 uppercase tracking-wider">
                  Copy this key now. It will not be shown again.
                </div>
                <div className="flex items-center gap-2 bg-black/30 rounded-lg border border-amber-500/25 px-4 py-3">
                  <code className="font-mono text-sm text-amber-400 flex-1 break-all" data-testid="text-new-key">{newKeyPlaintext}</code>
                  <button onClick={handleCopy} className="p-1.5 rounded text-white/55 hover:text-white/75" data-testid="button-copy-new-key">
                    {copied ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <Button size="sm" variant="outline" className="font-mono text-xs" onClick={() => { setShowCreate(false); setNewKeyPlaintext(null); }} data-testid="button-done-key">
                  Done
                </Button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-white/55">Organization</label>
                    <select
                      data-testid="select-key-org"
                      value={selectedOrg}
                      onChange={e => setSelectedOrg(e.target.value ? Number(e.target.value) : "")}
                      className={inputCls}
                    >
                      <option value="">Select org...</option>
                      {orgs.map(o => <option key={o.id} value={o.id}>{o.name} ({o.slug})</option>)}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-white/55">Label <span className="text-white/55">(optional)</span></label>
                    <input data-testid="input-key-label" value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Production key" className={inputCls} />
                  </div>
                </div>
                <Button data-testid="button-create-key" disabled={createMutation.isPending || !selectedOrg} onClick={() => createMutation.mutate()} className="font-mono text-xs">
                  {createMutation.isPending ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Creating...</> : "Generate Key"}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="p-4 space-y-3 overflow-x-auto" data-testid="skeleton-billing-keys">
          <div className="min-w-[600px]">
            <div className="grid grid-cols-6 gap-4 px-2 py-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="grid grid-cols-6 gap-4 px-2 py-3 border-t border-border/20">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-4 w-8" />
              </div>
            ))}
          </div>
        </div>
      ) : error ? (
        <Card className="glass-panel border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-keys">Failed to load API keys.</CardContent>
        </Card>
      ) : (
        <Card className="glass-panel overflow-hidden" data-testid="table-keys">
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              <div className="grid grid-cols-6 px-4 py-2 bg-black/30 border-b border-white/5">
                <button className={sortBtnClass} onClick={() => toggleSort("keyPrefix")} data-testid="sort-key-prefix">Key{sortIndicator("keyPrefix", sortConfig)}</button>
                <span className={`${sortBtnClass} cursor-default`}>Org</span>
                <button className={sortBtnClass} onClick={() => toggleSort("label")} data-testid="sort-key-label">Label{sortIndicator("label", sortConfig)}</button>
                <span className={`${sortBtnClass} cursor-default`}>Scopes</span>
                <button className={sortBtnClass} onClick={() => toggleSort("status")} data-testid="sort-key-status">Status{sortIndicator("status", sortConfig)}</button>
                <button className={`${sortBtnClass} justify-end`} onClick={() => toggleSort("createdAt")} data-testid="sort-key-created">Created{sortIndicator("createdAt", sortConfig)}</button>
              </div>
              {sortedData.length === 0 ? (
                <div className="flex flex-col items-center py-10 gap-2">
                  <KeyRound className="w-6 h-6 text-white/8" />
                  <p className="text-sm text-white/50 font-mono">No API keys yet.</p>
                </div>
              ) : sortedData.map((key, i) => (
                <div
                  key={key.id}
                  className={`grid grid-cols-6 px-4 py-2.5 border-b border-white/5 text-sm font-mono transition-colors ${i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"} hover:bg-white/[0.04]`}
                  data-testid={`row-key-${key.id}`}
                >
                  <span className="text-white/75">{key.keyPrefix}...****</span>
                  <span className="text-white/55 truncate">{orgNameMap.get(key.orgId) || `Org #${key.orgId}`}</span>
                  <span className="text-white/55 truncate">{key.label || "-"}</span>
                  <span className="text-white/55 text-xs">{key.scopes.join(", ")}</span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono font-bold ${key.status === "active" ? "text-green-400 border-green-500/25 bg-green-950/30" : "text-red-400 border-red-500/25 bg-red-950/30"}`}>
                      {key.status.toUpperCase()}
                    </Badge>
                    {key.status === "active" && (
                      <button
                        onClick={() => revokeMutation.mutate(key.id)}
                        disabled={revokeMutation.isPending}
                        className="text-xs font-mono text-red-400/50 hover:text-red-400 transition-colors"
                        data-testid={`button-revoke-key-${key.id}`}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                  <span className="text-white/50 text-right">{format(new Date(key.createdAt), "MMM d, yyyy")}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
