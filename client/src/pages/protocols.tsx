import { useState } from "react";
import { useProtocols, useProtocol } from "@/hooks/use-protocols";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader2, Shield, ChevronDown, ChevronRight, Check, X, AlertTriangle, FileText, Lock } from "lucide-react";
import { format } from "date-fns";
import { Link } from "wouter";

const ROMAN_NUMERALS = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX","XXI"];

function PhaseCard({ phase, index }: { phase: any; index: number }) {
  const [expanded, setExpanded] = useState(false);

  const isFullyImplemented = phase.validators?.length >= 3;
  const isPartial = phase.validators?.length >= 1 && !isFullyImplemented;
  const isStubbed = !phase.validators?.length;

  const implStatus = isFullyImplemented ? "IMPLEMENTED" : isPartial ? "PARTIAL" : "STUBBED";
  const implColor = isFullyImplemented ? "text-green-400 border-green-500/30 bg-green-950/20"
    : isPartial ? "text-yellow-400 border-yellow-500/30 bg-yellow-950/20"
      : "text-muted-foreground border-border/30 bg-black/20";

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className={`border border-border/30 rounded-lg overflow-hidden transition-all ${expanded ? "border-primary/30" : ""}`} data-testid={`card-phase-${index + 1}`}>
        <CollapsibleTrigger className="w-full">
          <div className="flex items-center gap-3 px-4 py-3 hover:bg-black/20 transition-colors text-left">
            <div className="w-8 h-8 rounded bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
              <span className="text-primary text-xs font-bold font-mono">{ROMAN_NUMERALS[index]}</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm truncate">{phase.name}</span>
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${implColor}`}>{implStatus}</span>
              </div>
              <p className="text-xs text-muted-foreground/70 truncate mt-0.5">{phase.description?.slice(0, 80)}...</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono text-muted-foreground">R:{phase.retryLimit}</span>
              {expanded ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
            </div>
          </div>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="border-t border-border/30 p-4 space-y-4 bg-black/20">
            <p className="text-sm text-muted-foreground">{phase.description}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground mb-2">Required Headings ({phase.requiredHeadings?.length || 0})</p>
                <div className="flex flex-wrap gap-1">
                  {phase.requiredHeadings?.map((h: string) => (
                    <span key={h} className="px-2 py-0.5 bg-blue-950/30 border border-blue-900/30 rounded text-blue-300/80 font-mono text-[10px]">{h}</span>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground mb-2">Validators ({phase.validators?.length || 0})</p>
                <div className="flex flex-wrap gap-1">
                  {phase.validators?.map((v: string) => (
                    <span key={v} className="px-2 py-0.5 bg-purple-950/30 border border-purple-900/30 rounded text-purple-300/80 font-mono text-[10px]">{v}</span>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground mb-2">Forbidden Patterns ({phase.forbiddenPatterns?.length || 0})</p>
                <div className="flex flex-wrap gap-1">
                  {phase.forbiddenPatterns?.slice(0, 6).map((p: string) => (
                    <span key={p} className="px-2 py-0.5 bg-red-950/30 border border-red-900/30 rounded text-red-300/80 font-mono text-[10px]">{p}</span>
                  ))}
                  {(phase.forbiddenPatterns?.length || 0) > 6 && (
                    <span className="text-muted-foreground/60 text-[10px]">+{phase.forbiddenPatterns.length - 6} more</span>
                  )}
                </div>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground mb-2">Hardlock Triggers ({phase.hardlockTriggers?.length || 0})</p>
                <div className="flex flex-wrap gap-1">
                  {phase.hardlockTriggers?.map((t: string) => (
                    <span key={t} className="px-2 py-0.5 bg-red-950/40 border border-red-800/30 rounded text-red-400/80 font-mono text-[10px]">
                      <Lock className="w-2 h-2 inline mr-1" />{t}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-border/20 text-xs font-mono text-muted-foreground">
              <span>Retry limit: {phase.retryLimit}</span>
              <span className="text-border/50">|</span>
              <span>Required outputs: {phase.requiredOutputs?.length || 0}</span>
              <span className="text-border/50">|</span>
              <span className={phase.hardlockTriggers?.includes("section_0_violation") ? "text-red-400" : "text-muted-foreground"}>
                {phase.hardlockTriggers?.includes("section_0_violation") ? "S0: HARDLOCK TRIGGER" : "S0: REPASS TRIGGER"}
              </span>
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

function ProtocolDetail({ protocolId }: { protocolId: number }) {
  const { data: protocol, isLoading } = useProtocol(protocolId);

  if (isLoading) return <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!protocol) return null;

  const def = protocol.definition as any;
  const phases = def?.phases || [];
  const metadata = def?.metadata;

  const implemented = phases.filter((p: any) => p.validators?.length >= 3).length;
  const partial = phases.filter((p: any) => p.validators?.length >= 1 && p.validators?.length < 3).length;
  const stubbed = phases.filter((p: any) => !p.validators?.length).length;

  return (
    <div className="space-y-6">
      {/* Protocol Header */}
      <Card className="glass-panel border-t-4 border-t-primary">
        <CardHeader>
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <div className="w-10 h-10 rounded-lg bg-primary/20 border border-primary/40 flex items-center justify-center">
                  <Shield className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-xl">{protocol.name}</CardTitle>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-xs font-mono bg-secondary/50 border border-secondary px-2 py-0.5 rounded">v{protocol.version}</span>
                    <span className="text-xs font-mono bg-red-950/30 border border-red-900/30 text-red-400 px-2 py-0.5 rounded">S0: ENFORCED</span>
                    <span className="text-xs font-mono text-muted-foreground">{phases.length} phases</span>
                  </div>
                </div>
              </div>
              <CardDescription className="text-sm">{protocol.description}</CardDescription>
            </div>
            <div className="text-xs font-mono text-muted-foreground text-right">
              <div>ID: PRT-{protocol.id}</div>
              <div className="mt-1">{format(new Date(protocol.createdAt), 'MMM d, yyyy')}</div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {metadata?.section0 && (
            <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg mb-4">
              <p className="text-xs font-mono text-primary mb-2 uppercase font-bold">Section 0 — Core Runtime Law</p>
              <p className="text-sm text-muted-foreground">{metadata.section0.definition}</p>
              <div className="mt-2 space-y-1">
                {metadata.section0.rules?.map((rule: string, i: number) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                    <span className="text-primary shrink-0 mt-0.5">•</span>
                    <span>{rule}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3 bg-green-950/20 border border-green-900/30 rounded-lg">
              <div className="text-2xl font-bold text-green-400">{implemented}</div>
              <div className="text-[10px] font-mono text-muted-foreground uppercase mt-1">Implemented</div>
            </div>
            <div className="p-3 bg-yellow-950/20 border border-yellow-900/30 rounded-lg">
              <div className="text-2xl font-bold text-yellow-400">{partial}</div>
              <div className="text-[10px] font-mono text-muted-foreground uppercase mt-1">Partial</div>
            </div>
            <div className="p-3 bg-black/30 border border-border/30 rounded-lg">
              <div className="text-2xl font-bold text-muted-foreground">{stubbed}</div>
              <div className="text-[10px] font-mono text-muted-foreground uppercase mt-1">Stubbed</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Phases */}
      <div className="space-y-2">
        <h2 className="text-sm font-mono uppercase text-muted-foreground tracking-wider px-1">Phase Definitions</h2>
        {phases.map((phase: any, idx: number) => (
          <PhaseCard key={phase.id} phase={phase} index={idx} />
        ))}
      </div>
    </div>
  );
}

export default function Protocols() {
  const { data: protocols, isLoading } = useProtocols();
  const [selectedId, setSelectedId] = useState<number | null>(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (selectedId !== null) {
    return (
      <div className="space-y-4 animate-in fade-in duration-300">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="hover-elevate text-muted-foreground" onClick={() => setSelectedId(null)} data-testid="button-back-protocols">
            Back to Protocols
          </Button>
        </div>
        <ProtocolDetail protocolId={selectedId} />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Protocols</h1>
          <p className="text-muted-foreground mt-1">Enforcement schemas and phase logic flows.</p>
        </div>
      </div>

      {!protocols?.length ? (
        <Card className="glass-panel">
          <CardContent className="flex flex-col items-center justify-center p-12 text-center">
            <Shield className="w-12 h-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-medium">No protocols found</h3>
            <p className="text-muted-foreground mt-1">Protocol definitions are loaded from protocol/generated/*.json</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {protocols.map((protocol) => {
            const def = protocol.definition as any;
            const phases = def?.phases || [];
            return (
              <Card key={protocol.id} className="glass-panel hover:border-primary/30 transition-colors cursor-pointer" data-testid={`card-protocol-${protocol.id}`} onClick={() => setSelectedId(protocol.id)}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/30 flex items-center justify-center shrink-0">
                        <Shield className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold text-lg">{protocol.name}</h3>
                          <span className="text-xs font-mono bg-secondary/50 border border-secondary px-2 py-0.5 rounded">v{protocol.version}</span>
                          <span className="text-xs font-mono bg-red-950/30 border border-red-900/30 text-red-400 px-2 py-0.5 rounded">S0</span>
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5">{protocol.description?.slice(0, 100)}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-2xl font-bold text-primary">{phases.length}</div>
                      <div className="text-xs font-mono text-muted-foreground">phases</div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-4 text-xs font-mono text-muted-foreground">
                    <span>ID: PRT-{protocol.id}</span>
                    <span className="text-border/50">|</span>
                    <span>{format(new Date(protocol.createdAt), 'MMM d, yyyy')}</span>
                    <span className="text-border/50">|</span>
                    <span className="text-primary/60">Click to inspect phases</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
