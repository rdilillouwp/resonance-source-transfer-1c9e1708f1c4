import { useState } from "react";
import { useLogs } from "@/hooks/use-logs";
import { useSessions } from "@/hooks/use-sessions";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Search, Shield } from "lucide-react";
import { format } from "date-fns";
import { Link } from "wouter";

export default function AuditLogs() {
  const [filterSessionId, setFilterSessionId] = useState<string>("all");
  const { data: logs, isLoading: isLoadingLogs } = useLogs(filterSessionId !== "all" ? parseInt(filterSessionId) : undefined);
  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const [search, setSearch] = useState("");

  const filteredLogs = logs?.filter(log => 
    log.action.toLowerCase().includes(search.toLowerCase()) || 
    (log.output && log.output.toLowerCase().includes(search.toLowerCase())) ||
    (log.prompt && log.prompt.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Audit Logs</h1>
          <p className="text-muted-foreground mt-1">Immutable record of all engine executions and decisions.</p>
        </div>
      </div>

      <Card className="glass-panel border-t-4 border-t-accent">
        <div className="p-4 border-b border-border/50 flex flex-col sm:flex-row gap-4 bg-black/20">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search actions or outputs..."
              className="pl-9 bg-black/50 border-border/50 focus-visible:ring-accent"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="w-full sm:w-[200px]">
            <Select disabled={isLoadingSessions} value={filterSessionId} onValueChange={setFilterSessionId}>
              <SelectTrigger className="bg-black/50 border-border/50">
                <SelectValue placeholder="All Sessions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sessions</SelectItem>
                {sessions?.map(s => (
                  <SelectItem key={s.id} value={s.id.toString()}>
                    SES-{s.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <CardContent className="p-0">
          {isLoadingLogs ? (
            <div className="flex justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-accent" /></div>
          ) : !filteredLogs?.length ? (
            <div className="flex flex-col items-center justify-center p-16 text-center">
              <Shield className="w-12 h-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium">No logs found</h3>
              <p className="text-muted-foreground mt-1 text-sm">Try adjusting your filters.</p>
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-black/40">
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className="w-[180px]">Timestamp</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead className="hidden md:table-cell">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.map((log) => (
                  <TableRow key={log.id} className="border-border/50 hover:bg-black/40 transition-colors">
                    <TableCell className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                      {format(new Date(log.createdAt), 'yyyy-MM-dd HH:mm:ss')}
                    </TableCell>
                    <TableCell>
                      <Link href={`/sessions/${log.sessionId}`} className="font-mono text-primary hover:underline text-sm">
                        SES-{log.sessionId}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className={`px-2 py-1 rounded text-[10px] font-mono font-bold uppercase tracking-wider ${
                        log.action === 'error' || log.action === 'hardlock' ? 'bg-destructive/20 text-destructive border border-destructive/30' :
                        log.action === 'execute' ? 'bg-primary/20 text-primary border border-primary/30' :
                        'bg-accent/20 text-accent border border-accent/30'
                      }`}>
                        {log.action}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell max-w-md">
                      <div className="truncate text-xs font-mono text-muted-foreground bg-black/30 p-1.5 rounded border border-border/30">
                        {log.output || log.prompt || JSON.stringify(log.details) || '-'}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
