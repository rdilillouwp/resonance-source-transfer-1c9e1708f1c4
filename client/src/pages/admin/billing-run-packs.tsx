import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Package, Plus, Trash2, Check, X, Edit2 } from "lucide-react";

interface CreditPack {
  id: number;
  slug: string;
  name: string;
  credits: number;
  priceCents: number;
  isActive: boolean;
  displayOrder: number;
}

const PACKS_KEY = "/api/admin/billing/credit-packs";

function PackRow({ pack, onSave, onDelete }: { pack: CreditPack; onSave: (updates: Partial<CreditPack>) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: pack.name, credits: String(pack.credits), priceCents: String(pack.priceCents), displayOrder: String(pack.displayOrder) });

  const handleSave = () => {
    onSave({
      name: form.name,
      credits: parseInt(form.credits, 10),
      priceCents: parseInt(form.priceCents, 10),
      displayOrder: parseInt(form.displayOrder, 10),
    });
    setEditing(false);
  };

  return (
    <div
      className="rounded-lg px-4 py-3 flex items-center gap-3 flex-wrap"
      style={{ background: "rgba(255,255,255,0.02)", border: `1px solid ${pack.isActive ? "rgba(74,222,128,0.2)" : "rgba(255,255,255,0.06)"}` }}
      data-testid={`row-pack-${pack.slug}`}
    >
      {editing ? (
        <>
          <div className="flex flex-wrap gap-2 flex-1 min-w-0">
            <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="h-7 text-xs font-mono w-32" placeholder="Name" data-testid={`input-pack-name-${pack.slug}`} />
            <Input value={form.credits} onChange={e => setForm(f => ({ ...f, credits: e.target.value }))} className="h-7 text-xs font-mono w-20" placeholder="Credits" type="number" min="1" data-testid={`input-pack-credits-${pack.slug}`} />
            <Input value={form.priceCents} onChange={e => setForm(f => ({ ...f, priceCents: e.target.value }))} className="h-7 text-xs font-mono w-24" placeholder="Price (¢)" type="number" min="1" data-testid={`input-pack-price-${pack.slug}`} />
            <Input value={form.displayOrder} onChange={e => setForm(f => ({ ...f, displayOrder: e.target.value }))} className="h-7 text-xs font-mono w-20" placeholder="Order" type="number" data-testid={`input-pack-order-${pack.slug}`} />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button size="sm" onClick={handleSave} className="h-7 px-2 font-mono text-[11px]" style={{ background: "rgba(74,222,128,0.15)", border: "1px solid rgba(74,222,128,0.3)", color: "#4ade80" }} data-testid={`button-save-pack-${pack.slug}`}>
              <Check className="w-3 h-3 mr-1" /> Save
            </Button>
            <Button size="sm" onClick={() => setEditing(false)} variant="ghost" className="h-7 px-2 font-mono text-[11px]" data-testid={`button-cancel-pack-${pack.slug}`}>
              <X className="w-3 h-3" />
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex-1 min-w-0 flex flex-wrap gap-4 items-center">
            <div>
              <span className="text-xs font-mono font-bold uppercase" style={{ color: pack.isActive ? "rgba(74,222,128,0.9)" : "rgba(255,255,255,0.4)" }}>
                {pack.name}
              </span>
              <span className="ml-2 text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.25)" }}>({pack.slug})</span>
            </div>
            <div className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
              <Package className="w-3 h-3 inline mr-1" />{pack.credits} run{pack.credits !== 1 ? "s" : ""}
            </div>
            <div className="text-xs font-mono font-bold" style={{ color: "#4ade80" }}>
              ${(pack.priceCents / 100).toFixed(2)}
            </div>
            <div className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
              order: {pack.displayOrder}
            </div>
            <div
              className="rounded px-2 py-0.5 text-[10px] font-mono uppercase font-bold"
              style={{
                background: pack.isActive ? "rgba(74,222,128,0.12)" : "rgba(239,68,68,0.1)",
                color: pack.isActive ? "#4ade80" : "#ef4444",
                border: `1px solid ${pack.isActive ? "rgba(74,222,128,0.25)" : "rgba(239,68,68,0.2)"}`,
              }}
              data-testid={`status-pack-${pack.slug}`}
            >
              {pack.isActive ? "Active" : "Inactive"}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              size="sm"
              onClick={() => onSave({ isActive: !pack.isActive })}
              className="h-7 px-2 font-mono text-[11px]"
              style={{
                background: pack.isActive ? "rgba(239,68,68,0.1)" : "rgba(74,222,128,0.1)",
                border: `1px solid ${pack.isActive ? "rgba(239,68,68,0.25)" : "rgba(74,222,128,0.25)"}`,
                color: pack.isActive ? "#ef4444" : "#4ade80",
              }}
              data-testid={`button-toggle-pack-${pack.slug}`}
            >
              {pack.isActive ? "Deactivate" : "Activate"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)} className="h-7 px-2" data-testid={`button-edit-pack-${pack.slug}`}>
              <Edit2 className="w-3 h-3" />
            </Button>
            <Button size="sm" variant="ghost" onClick={onDelete} className="h-7 px-2 text-red-400 hover:text-red-300" data-testid={`button-delete-pack-${pack.slug}`}>
              <Trash2 className="w-3 h-3" />
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export default function BillingRunPacks() {
  const { toast } = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ slug: "", name: "", credits: "", priceCents: "", displayOrder: "0" });

  const packsQuery = useQuery<CreditPack[]>({
    queryKey: [PACKS_KEY],
    queryFn: async () => {
      const res = await adminFetch(PACKS_KEY);
      if (!res.ok) throw new Error("Failed to load packs");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof addForm) => {
      const res = await adminFetch(PACKS_KEY, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: data.slug,
          name: data.name,
          credits: parseInt(data.credits, 10),
          priceCents: parseInt(data.priceCents, 10),
          displayOrder: parseInt(data.displayOrder, 10),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [PACKS_KEY] });
      setShowAdd(false);
      setAddForm({ slug: "", name: "", credits: "", priceCents: "", displayOrder: "0" });
      toast({ title: "Pack created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: number; updates: Partial<CreditPack> }) => {
      const res = await adminFetch(`${PACKS_KEY}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [PACKS_KEY] });
      toast({ title: "Pack updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`${PACKS_KEY}/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [PACKS_KEY] });
      toast({ title: "Pack deleted" });
    },
    onError: () => toast({ title: "Error", description: "Could not delete pack", variant: "destructive" }),
  });

  const packs = packsQuery.data ?? [];

  return (
    <div className="space-y-6" data-testid="section-run-packs">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-mono font-bold uppercase tracking-wider" style={{ color: "rgba(74,222,128,0.9)" }}>
            Run Packs
          </h3>
          <p className="text-xs font-mono mt-1" style={{ color: "rgba(255,255,255,0.4)" }}>
            Each pack adds run credits to the purchaser's account balance. Each run costs exactly 1 credit.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => setShowAdd(v => !v)}
          className="font-mono text-[11px] h-8"
          style={{ background: "rgba(74,222,128,0.12)", border: "1px solid rgba(74,222,128,0.25)", color: "#4ade80" }}
          data-testid="button-add-pack"
        >
          <Plus className="w-3 h-3 mr-1" /> Add Pack
        </Button>
      </div>

      {showAdd && (
        <div
          className="rounded-lg p-4 space-y-3"
          style={{ background: "rgba(74,222,128,0.04)", border: "1px solid rgba(74,222,128,0.18)" }}
          data-testid="form-add-pack"
        >
          <div className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: "rgba(74,222,128,0.8)" }}>New Pack</div>
          <div className="flex flex-wrap gap-2">
            <Input value={addForm.slug} onChange={e => setAddForm(f => ({ ...f, slug: e.target.value }))} className="h-8 text-xs font-mono w-32" placeholder="slug (e.g. lite)" data-testid="input-new-slug" />
            <Input value={addForm.name} onChange={e => setAddForm(f => ({ ...f, name: e.target.value }))} className="h-8 text-xs font-mono w-36" placeholder="Display Name" data-testid="input-new-name" />
            <Input value={addForm.credits} onChange={e => setAddForm(f => ({ ...f, credits: e.target.value }))} className="h-8 text-xs font-mono w-24" placeholder="# Runs" type="number" min="1" data-testid="input-new-credits" />
            <Input value={addForm.priceCents} onChange={e => setAddForm(f => ({ ...f, priceCents: e.target.value }))} className="h-8 text-xs font-mono w-28" placeholder="Price (cents)" type="number" min="1" data-testid="input-new-price-cents" />
            <Input value={addForm.displayOrder} onChange={e => setAddForm(f => ({ ...f, displayOrder: e.target.value }))} className="h-8 text-xs font-mono w-20" placeholder="Order" type="number" data-testid="input-new-order" />
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => createMutation.mutate(addForm)}
              disabled={createMutation.isPending || !addForm.slug || !addForm.name || !addForm.credits || !addForm.priceCents}
              className="font-mono text-[11px] h-8"
              style={{ background: "rgba(74,222,128,0.15)", border: "1px solid rgba(74,222,128,0.3)", color: "#4ade80" }}
              data-testid="button-create-pack"
            >
              {createMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Check className="w-3 h-3 mr-1" />}
              Create
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)} className="font-mono text-[11px] h-8" data-testid="button-cancel-add">
              Cancel
            </Button>
          </div>
        </div>
      )}

      {packsQuery.isLoading ? (
        <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.4)" }}>
          <Loader2 className="w-3 h-3 animate-spin" /> Loading packs...
        </div>
      ) : packs.length === 0 ? (
        <div className="text-xs font-mono text-center py-8" style={{ color: "rgba(255,255,255,0.3)" }} data-testid="text-no-packs">
          No run packs configured. Add one above.
        </div>
      ) : (
        <div className="space-y-2">
          {packs.sort((a, b) => a.displayOrder - b.displayOrder).map(pack => (
            <PackRow
              key={pack.id}
              pack={pack}
              onSave={updates => updateMutation.mutate({ id: pack.id, updates })}
              onDelete={() => deleteMutation.mutate(pack.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
