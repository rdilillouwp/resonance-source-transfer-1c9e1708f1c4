import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Loader2, Copy, Check, Trash2, Plus, Key } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface InviteCode {
  id: number;
  code: string;
  label: string | null;
  maxUses: number;
  useCount: number;
  createdAt: string;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      data-testid={`button-copy-${text}`}
      onClick={handleCopy}
      className="ml-1.5 p-1 rounded text-white/25 hover:text-white/60 transition-colors"
      title="Copy code"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

export default function AdminInvites() {
  const { toast } = useToast();
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState(1);

  const { data: codes = [], isLoading } = useQuery<InviteCode[]>({
    queryKey: ["/api/admin/invites"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/invites");
      if (!res.ok) throw new Error("Failed to load codes");
      return res.json();
    },
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: label.trim() || undefined, maxUses }),
      });
      if (!res.ok) throw new Error("Failed to generate code");
      return res.json();
    },
    onSuccess: (code: InviteCode) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
      setLabel("");
      setMaxUses(1);
      toast({ title: "Code generated", description: `Code: ${code.code}` });
    },
    onError: () => toast({ title: "Error", description: "Failed to generate code", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/invites/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] }),
    onError: () => toast({ title: "Error", description: "Failed to delete code", variant: "destructive" }),
  });

  const inputClass = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2 text-sm font-mono text-white/70 placeholder:text-white/20 focus:outline-none focus:border-primary/35 transition-colors";

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg border border-primary/30 bg-primary/10 flex items-center justify-center">
          <Key className="w-4 h-4 text-primary/70" />
        </div>
        <div>
          <h1 className="text-base font-bold tracking-wide text-white/80">Invite Codes</h1>
          <p className="text-[11px] font-mono text-white/30">Generate and manage access codes for the public runtime.</p>
        </div>
      </div>

      <div className="border border-white/8 rounded-xl p-5 space-y-4 bg-white/[0.02]">
        <div className="text-[10px] font-mono text-white/30 uppercase tracking-widest">Generate New Code</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 space-y-1">
            <label className="text-[10px] font-mono text-white/30">Label <span className="text-white/15">(optional)</span></label>
            <input
              data-testid="input-invite-label"
              type="text"
              placeholder="e.g. Beta tester, Press access..."
              value={label}
              onChange={e => setLabel(e.target.value)}
              className={`w-full ${inputClass}`}
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-mono text-white/30">Max uses</label>
            <input
              data-testid="input-invite-max-uses"
              type="number"
              min={1}
              max={9999}
              value={maxUses}
              onChange={e => setMaxUses(Math.max(1, parseInt(e.target.value) || 1))}
              className={`w-full ${inputClass}`}
            />
          </div>
        </div>
        <div className="text-[10px] font-mono text-white/20">
          How many times can this code be used? Set to a high number for a shared link, or 1 for a single-use personal code.
        </div>
        <Button
          data-testid="button-generate-code"
          onClick={() => generateMutation.mutate()}
          disabled={generateMutation.isPending}
          size="sm"
          className="font-mono text-xs"
        >
          {generateMutation.isPending
            ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Generating...</>
            : <><Plus className="w-3.5 h-3.5 mr-2" />Generate Code</>}
        </Button>
      </div>

      <div className="space-y-2">
        <div className="text-[10px] font-mono text-white/30 uppercase tracking-widest">
          {codes.length} code{codes.length !== 1 ? "s" : ""}
        </div>

        {isLoading && (
          <div className="flex items-center gap-2 text-xs font-mono text-white/25 py-4">
            <Loader2 className="w-4 h-4 animate-spin" />Loading...
          </div>
        )}

        {!isLoading && codes.length === 0 && (
          <div className="border border-white/5 rounded-xl p-6 text-center text-xs font-mono text-white/20">
            No codes yet. Generate one above.
          </div>
        )}

        <div className="space-y-2">
          {codes.map(code => {
            const exhausted = code.useCount >= code.maxUses;
            return (
              <div
                key={code.id}
                data-testid={`row-invite-${code.id}`}
                className="border border-white/8 rounded-xl p-4 flex items-center gap-4 bg-white/[0.015] hover:bg-white/[0.025] transition-colors"
              >
                <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-3 items-center">
                  <div className="flex items-center gap-0.5">
                    <span className="text-sm font-mono font-bold tracking-[0.15em] text-white/75" data-testid={`text-code-${code.id}`}>
                      {code.code}
                    </span>
                    <CopyButton text={code.code} />
                  </div>
                  <div className="text-xs font-mono text-white/35 truncate">
                    {code.label || <span className="text-white/15 italic">No label</span>}
                  </div>
                  <div className="text-xs font-mono text-white/40">
                    <span className={exhausted ? "text-amber-400/70" : "text-white/55"}>{code.useCount}</span>
                    <span className="text-white/20"> / {code.maxUses}</span>
                    <span className="text-white/20 ml-1">uses</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border ${
                      exhausted
                        ? "bg-amber-950/30 border-amber-500/25 text-amber-400/70"
                        : "bg-green-950/30 border-green-500/25 text-green-400/70"
                    }`}>
                      {exhausted ? "EXHAUSTED" : "ACTIVE"}
                    </span>
                    <span className="text-[9px] font-mono text-white/20 hidden sm:block">
                      {new Date(code.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </span>
                  </div>
                </div>
                <button
                  data-testid={`button-delete-code-${code.id}`}
                  onClick={() => deleteMutation.mutate(code.id)}
                  disabled={deleteMutation.isPending}
                  className="p-1.5 rounded text-white/20 hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                  title="Delete code"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
