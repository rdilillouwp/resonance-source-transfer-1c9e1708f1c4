import { useState } from "react";
import { useParams, Link } from "wouter";
import { useSession, useExecuteSession } from "@/hooks/use-sessions";
import { useProtocol } from "@/hooks/use-protocols";
import { useLogs } from "@/hooks/use-logs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Terminal, ArrowRight, PlayCircle, AlertCircle, FileJson, ArrowLeft } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/status-badge";
import { format } from "date-fns";

export default function SessionRunner() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parseInt(id || "0");
  
  const { data: session, isLoading: isSessionLoading } = useSession(sessionId);
  const { data: protocol, isLoading: isProtocolLoading } = useProtocol(session?.protocolId || 0);
  const { data: logs, isLoading: isLogsLoading } = useLogs(sessionId);
  
  const executeSession = useExecuteSession();
  const { toast } = useToast();
  const [input, setInput] = useState("");

  if (isSessionLoading || isProtocolLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!session || !protocol) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <h2 className="text-xl font-bold">Session Not Found</h2>
        <p className="text-muted-foreground">The requested execution session does not exist.</p>
        <Link href="/sessions">
          <Button variant="outline">Back to Sessions</Button>
        </Link>
      </div>
    );
  }

  const isComplete = session.status === "completed";
  const isLocked = session.status === "hardlocked";
  const definitionJson = JSON.stringify(protocol.definition, null, 2);

  const handleExecute = () => {
    executeSession.mutate({ id: sessionId, input }, {
      onSuccess: () => {
        toast({ title: "Phase executed successfully" });
        setInput("");
      },
      onError: (err) => {
        toast({ title: "Execution failed", description: err.message, variant: "destructive" });
      }
    });
  };

  return (
    <div className="flex flex-col h-[calc(100vh-6rem)] animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4 shrink-0">
        <div className="flex items-center gap-3">
          <Link href="/sessions">
            <Button variant="ghost" size="icon" className="hover-elevate -ml-2 text-muted-foreground hover:text-foreground">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight font-mono">SES-{session.id}</h1>
              <StatusBadge status={session.status} />
            </div>
            <p className="text-sm text-muted-foreground mt-1">Running protocol: <span className="text-foreground font-medium">{protocol.name}</span></p>
          </div>
        </div>
        
        <div className="flex items-center gap-4 bg-black/40 px-4 py-2 rounded-lg border border-border/50">
          <div className="text-sm">
            <span className="text-muted-foreground mr-2">Phase Index:</span>
            <span className="font-mono font-bold text-accent">{session.currentPhaseIndex}</span>
          </div>
          <div className="w-px h-4 bg-border"></div>
          <div className="text-sm">
            <span className="text-muted-foreground mr-2">Engine:</span>
            <span className="font-mono text-primary">{session.provider}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 min-h-0">
        {/* Left Column: Context & Protocol */}
        <div className="flex flex-col gap-4 min-h-0">
          <Card className="glass-panel flex-1 flex flex-col min-h-0">
            <CardHeader className="py-3 px-4 border-b border-border/50 bg-black/20 shrink-0">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <FileJson className="w-4 h-4 text-accent" />
                Protocol Definition
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 overflow-auto bg-black/40">
              <pre className="p-4 text-xs font-mono text-muted-foreground whitespace-pre-wrap break-words">
                {definitionJson}
              </pre>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Execution & Logs */}
        <div className="flex flex-col gap-4 min-h-0">
          <Card className="glass-panel border-t-4 border-t-primary shrink-0">
            <CardHeader className="py-3 px-4 border-b border-border/50">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Terminal className="w-4 h-4 text-primary" />
                Execution Control
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              {isComplete ? (
                <div className="p-4 bg-green-500/10 border border-green-500/20 rounded-lg text-center">
                  <p className="text-green-500 font-medium">Session Completed Successfully</p>
                </div>
              ) : isLocked ? (
                <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-lg text-center space-y-2">
                  <p className="text-destructive font-medium">Session Hardlocked</p>
                  <p className="text-sm text-destructive/80">Manual intervention required to unlock execution.</p>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <Textarea 
                      placeholder="Optional input for next phase..."
                      value={input}
                      onChange={e => setInput(e.target.value)}
                      className="resize-none h-20 bg-black/50 font-mono text-sm focus-visible:ring-primary"
                    />
                  </div>
                  <Button 
                    onClick={handleExecute} 
                    disabled={executeSession.isPending}
                    className="w-full hover-elevate active-elevate shadow-lg shadow-primary/20"
                  >
                    {executeSession.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <PlayCircle className="w-4 h-4 mr-2" />
                    )}
                    Execute Next Phase
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="glass-panel flex-1 flex flex-col min-h-0">
            <CardHeader className="py-3 px-4 border-b border-border/50 bg-black/20 shrink-0">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <ArrowRight className="w-4 h-4 text-muted-foreground" />
                Execution Logs
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 flex-1 overflow-auto">
              {isLogsLoading ? (
                <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
              ) : !logs?.length ? (
                <div className="flex flex-col items-center justify-center p-8 text-center text-muted-foreground h-full">
                  <p className="text-sm">Awaiting execution...</p>
                </div>
              ) : (
                <div className="flex flex-col">
                  {logs.map((log, i) => (
                    <div key={log.id} className={`p-4 border-b border-border/30 ${i % 2 === 0 ? 'bg-black/10' : 'bg-transparent'}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-mono font-bold text-accent uppercase tracking-wider">{log.action}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {format(new Date(log.createdAt), 'HH:mm:ss.SSS')}
                        </span>
                      </div>
                      
                      {log.prompt && (
                        <div className="mb-2">
                          <span className="text-[10px] text-muted-foreground uppercase">Input</span>
                          <pre className="mt-1 text-xs font-mono text-blue-300/80 bg-blue-950/20 p-2 rounded border border-blue-900/30 whitespace-pre-wrap">
                            {log.prompt}
                          </pre>
                        </div>
                      )}
                      
                      {log.output && (
                        <div>
                          <span className="text-[10px] text-muted-foreground uppercase">Output</span>
                          <pre className={`mt-1 text-xs font-mono p-2 rounded border whitespace-pre-wrap ${
                            log.action === 'error' || log.action === 'hardlock' 
                              ? 'text-red-300/80 bg-red-950/20 border-red-900/30' 
                              : 'text-green-300/80 bg-green-950/20 border-green-900/30'
                          }`}>
                            {log.output}
                          </pre>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
