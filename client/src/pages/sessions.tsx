import { useState } from "react";
import { Link } from "wouter";
import { useSessions, useCreateSession } from "@/hooks/use-sessions";
import { useProtocols } from "@/hooks/use-protocols";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Play, Terminal } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { StatusBadge } from "@/components/status-badge";

export default function Sessions() {
  const { data: sessions, isLoading: isLoadingSessions } = useSessions();
  const { data: protocols, isLoading: isLoadingProtocols } = useProtocols();
  const createSession = useCreateSession();
  const { toast } = useToast();
  
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    protocolId: "",
    provider: "OpenAI",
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
      onSuccess: () => {
        toast({ title: "Session started successfully" });
        setOpen(false);
        setFormData({ protocolId: "", provider: "OpenAI" });
      },
      onError: (err) => {
        toast({ title: "Error starting session", description: err.message, variant: "destructive" });
      }
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Active Sessions</h1>
          <p className="text-muted-foreground mt-1">Manage and monitor running protocol enforcements.</p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="hover-elevate shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 text-primary-foreground">
              <Play className="w-4 h-4 mr-2" />
              New Session
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px] border-border bg-card">
            <DialogHeader>
              <DialogTitle>Start Execution Session</DialogTitle>
              <DialogDescription>
                Select a protocol to enforce.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label>Protocol</Label>
                <Select disabled={isLoadingProtocols} value={formData.protocolId} onValueChange={(val) => setFormData(p => ({ ...p, protocolId: val }))}>
                  <SelectTrigger className="bg-black/50">
                    <SelectValue placeholder="Select a protocol..." />
                  </SelectTrigger>
                  <SelectContent>
                    {protocols?.map(p => (
                      <SelectItem key={p.id} value={p.id.toString()}>
                        {p.name} (v{p.version})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Provider Engine</Label>
                <Input 
                  required 
                  value={formData.provider}
                  onChange={e => setFormData(p => ({ ...p, provider: e.target.value }))}
                  className="bg-black/50"
                />
              </div>
              <div className="flex justify-end pt-4 border-t border-border">
                <Button type="submit" disabled={createSession.isPending || !formData.protocolId} className="w-full sm:w-auto">
                  {createSession.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                  Initialize Session
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="glass-panel">
        <CardContent className="p-0">
          {isLoadingSessions || isLoadingProtocols ? (
            <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
          ) : !sessions?.length ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Terminal className="w-12 h-12 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium">No sessions found</h3>
              <p className="text-muted-foreground mt-1">Start a new session to run a protocol.</p>
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-black/40">
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className="w-[100px]">Session</TableHead>
                  <TableHead>Protocol</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Provider</TableHead>
                  <TableHead className="hidden lg:table-cell">Started</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((session) => {
                  const protocol = protocols?.find(p => p.id === session.protocolId);
                  return (
                    <TableRow key={session.id} className="border-border/50 hover:bg-black/40 transition-colors">
                      <TableCell className="font-mono text-muted-foreground">SES-{session.id}</TableCell>
                      <TableCell className="font-medium">{protocol?.name || 'Unknown'}</TableCell>
                      <TableCell>
                        <StatusBadge status={session.status} />
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground text-sm">
                        {session.provider}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-muted-foreground text-sm">
                        {format(new Date(session.createdAt), 'MMM d, HH:mm')}
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/sessions/${session.id}`}>
                          <Button size="sm" variant={session.status === 'in_progress' ? 'default' : 'secondary'} className="hover-elevate">
                            {session.status === 'in_progress' ? 'Resume' : 'View'}
                          </Button>
                        </Link>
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
