import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useSessions, useCreateSession } from "@/hooks/use-sessions";
import { useProtocols } from "@/hooks/use-protocols";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Loader2, Play, Terminal, Shield, Lock, Check, Activity } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format, formatDistanceToNow } from "date-fns";
import { StatusBadge } from "@/components/status-badge";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import type { Session } from "@shared/schema";

const ROMAN_NUMERALS = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX","XXI"];

const PROVIDERS = [
  { value: "openai", label: "OpenAI (GPT-5.1)", status: "ACTIVE" },
  { value: "anthropic", label: "Anthropic (Claude)", status: "STUBBED" },
  { value: "gemini", label: "Google Gemini", status: "STUBBED" },
];

type SessionSortKey = "id" | "status" | "provider" | "createdAt";

const sessionComparators: Record<SessionSortKey, (a: Session, b: Session) => number> = {
  id: (a, b) => a.id - b.id,
  status: (a, b) => a.status.localeCompare(b.status),
  provider: (a, b) => a.provider.localeCompare(b.provider),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

const sortHeaderClass = "cursor-pointer select-none hover:text-foreground/70 transition-colors whitespace-nowrap";

export default function Sessions() {
  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const { data: protocols, isLoading: isLoadingProtocols } = useProtocols();
  const createSession = useCreateSession();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const { sortedData, sortConfig, toggleSort } = useSortableTable(
    sessions, "createdAt" as SessionSortKey, "desc", sessionComparators
  );

  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    protocolId: "",
    provider: "openai",
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.protocolId) {
      toast({ title: "Validation Error", description: "Please select a protocol", variant: "destructive" });
      return;
    }
    createSession.mutate({
      protocolId: parseInt(formData.protocolId),
      provider: formData.provider,
    }, {
      onSuccess: (session) => {
        toast({ title: "Session initialized", description: `SES-${String(session.id).padStart(4,"0")} ready for execution.` });
        setOpen(false);
        setFormData({ protocolId: "", provider: "openai" });
        navigate(`/sessions/${session.id}`);
      },
      onError: (err) => {
        toast({ title: "Error starting session", description: err.message, variant: "destructive" });
      }
    });
  };

  const activeSessions = sessions?.filter(s => s.status === "in_progress") || [];
  const lockedSessions = sessions?.filter(s => s.status === "hardlocked") || [];
  const completedSessions = sessions?.filter(s => s.status === "completed") || [];

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <WolfPageHeader title="Execution Sessions" subtitle="Manage RESONANCE protocol enforcement sessions" icon={Terminal} />

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="px-2 py-1 bg-blue-950/30 border border-blue-900/30 text-blue-400 rounded">{activeSessions.length} ACTIVE</span>
            <span className="px-2 py-1 bg-red-950/30 border border-red-900/30 text-destructive rounded">{lockedSessions.length} LOCKED</span>
            <span className="px-2 py-1 bg-green-950/30 border border-green-900/30 text-green-400 rounded">{completedSessions.length} DONE</span>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="hover-elevate shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 text-primary-foreground" data-testid="button-new-session">
                <Play className="w-4 h-4 mr-2" />
                New Session
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[480px] border-border bg-card">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary" />
                  Initialize Execution Session
                </DialogTitle>
                <DialogDescription>
                  Select a protocol and AI provider. Section 0 enforcement will be activated automatically.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4 mt-2">
                <div className="space-y-2">
                  <Label className="text-xs font-mono uppercase text-muted-foreground">Protocol</Label>
                  <Select disabled={isLoadingProtocols} value={formData.protocolId} onValueChange={(val) => setFormData(p => ({ ...p, protocolId: val }))}>
                    <SelectTrigger className="bg-black/50" data-testid="select-protocol">
                      <SelectValue placeholder="Select protocol..." />
                    </SelectTrigger>
                    <SelectContent>
                      {protocols?.map(p => {
                        const phases = (p.definition as any)?.phases?.length || 0;
                        return (
                          <SelectItem key={p.id} value={p.id.toString()} data-testid={`option-protocol-${p.id}`}>
                            <div className="flex items-center gap-2">
                              <span>{p.name} v{p.version}</span>
                              <span className="text-xs text-muted-foreground">({phases} phases)</span>
                            </div>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs font-mono uppercase text-muted-foreground">AI Provider Engine</Label>
                  <Select value={formData.provider} onValueChange={(val) => setFormData(p => ({ ...p, provider: val }))}>
                    <SelectTrigger className="bg-black/50" data-testid="select-provider">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROVIDERS.map(prov => (
                        <SelectItem key={prov.value} value={prov.value} data-testid={`option-provider-${prov.value}`}>
                          <div className="flex items-center gap-2">
                            <span>{prov.label}</span>
                            <span className={`text-[10px] font-mono px-1 py-0.5 rounded ${prov.status === "ACTIVE" ? "bg-green-950/40 text-green-400" : "bg-black/40 text-muted-foreground"}`}>
                              {prov.status}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg text-xs font-mono text-muted-foreground space-y-1">
                  <div className="flex items-center gap-2 text-primary font-bold">
                    <Shield className="w-3 h-3" />
                    SECTION 0 WILL BE ACTIVATED ON INITIALIZATION
                  </div>
                  <div>• Structural deviation tolerance: ZERO</div>
                  <div>• Retry limit per phase: 3</div>
                  <div>• Hardlock on validation failure: ENABLED</div>
                  <div>• Audit logging: FULL</div>
                </div>
                <div className="flex justify-end pt-3 border-t border-border">
                  <Button type="submit" disabled={createSession.isPending || !formData.protocolId} className="w-full sm:w-auto" data-testid="button-initialize-session">
                    {createSession.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Play className="w-4 h-4 mr-2" />}
                    Initialize Session
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className="glass-panel">
        <CardContent className="p-0">
          {isLoadingSessions || isLoadingProtocols ? (
            <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
          ) : !sessions?.length ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Terminal className="w-12 h-12 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium">No sessions yet</h3>
              <p className="text-muted-foreground mt-1">Initialize a new session to begin protocol enforcement.</p>
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-black/40">
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className={`w-[100px] ${sortHeaderClass}`} onClick={() => toggleSort("id")} data-testid="sort-session-id">
                    Session{sortIndicator("id", sortConfig)}
                  </TableHead>
                  <TableHead>Protocol</TableHead>
                  <TableHead className={sortHeaderClass} onClick={() => toggleSort("status")} data-testid="sort-session-status">
                    Status{sortIndicator("status", sortConfig)}
                  </TableHead>
                  <TableHead className="hidden md:table-cell">Progress</TableHead>
                  <TableHead className={`hidden md:table-cell ${sortHeaderClass}`} onClick={() => toggleSort("provider")} data-testid="sort-session-provider">
                    Provider{sortIndicator("provider", sortConfig)}
                  </TableHead>
                  <TableHead className={`hidden lg:table-cell ${sortHeaderClass}`} onClick={() => toggleSort("createdAt")} data-testid="sort-session-createdAt">
                    Started{sortIndicator("createdAt", sortConfig)}
                  </TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedData.map((session) => {
                  const protocol = protocols?.find(p => p.id === session.protocolId);
                  const phases = (protocol?.definition as any)?.phases || [];
                  const totalPhases = phases.length;
                  const phasePct = totalPhases > 0 ? Math.round((session.currentPhaseIndex / totalPhases) * 100) : 0;
                  const currentPhaseName = phases[session.currentPhaseIndex]?.name;

                  return (
                    <TableRow key={session.id} className="border-border/50 hover:bg-black/40 transition-colors" data-testid={`row-session-${session.id}`}>
                      <TableCell className="font-mono text-sm">
                        <span className="text-muted-foreground">SES-</span>
                        <span>{String(session.id).padStart(4,"0")}</span>
                      </TableCell>
                      <TableCell>
                        <div>
                          <span className="font-medium text-sm">{protocol?.name || ((session as any).routeProfile ? (session as any).routeProfile.charAt(0).toUpperCase() + (session as any).routeProfile.slice(1) : "Unknown")}</span>
                          {currentPhaseName && (
                            <div className="text-xs text-muted-foreground truncate max-w-[160px]">
                              {ROMAN_NUMERALS[session.currentPhaseIndex]}: {currentPhaseName}
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={session.status} />
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="space-y-1 w-32">
                          <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
                            <span>{session.currentPhaseIndex}/{totalPhases}</span>
                            <span>{phasePct}%</span>
                          </div>
                          <div className="h-1 bg-black/40 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${session.status === "hardlocked" ? "bg-destructive" : session.status === "completed" ? "bg-green-500" : "bg-primary"}`}
                              style={{ width: `${phasePct}%` }}
                            />
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground text-xs font-mono">
                        {session.provider.toUpperCase()}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-muted-foreground text-xs">
                        {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {session.status === "completed" && (
                            <Link href={`/sessions/${session.id}/bundle`}>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-[10px] font-mono text-white/30 hover:text-white/60 hover:bg-white/5 border border-white/8 hover:border-white/15 h-7 px-2"
                                data-testid={`button-bundle-session-${session.id}`}
                              >
                                Bundle
                              </Button>
                            </Link>
                          )}
                          <Link href={`/sessions/${session.id}`}>
                            <Button
                              size="sm"
                              variant={session.status === "in_progress" ? "default" : "secondary"}
                              className="hover-elevate"
                              data-testid={`button-view-session-${session.id}`}
                            >
                              {session.status === "in_progress" ? (
                                <><Activity className="w-3 h-3 mr-1" />Run</>
                              ) : session.status === "hardlocked" ? (
                                <><Lock className="w-3 h-3 mr-1" />Review</>
                              ) : (
                                <><Check className="w-3 h-3 mr-1" />View</>
                              )}
                            </Button>
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
