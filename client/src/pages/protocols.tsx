import { useState } from "react";
import { useProtocols, useCreateProtocol } from "@/hooks/use-protocols";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Loader2, Plus, Code, FileJson } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

const DEFAULT_JSON = `{\n  "phases": [\n    {\n      "id": "init",\n      "name": "Initialization",\n      "requires": "Check system status"\n    }\n  ]\n}`;

export default function Protocols() {
  const { data: protocols, isLoading } = useProtocols();
  const createProtocol = useCreateProtocol();
  const { toast } = useToast();
  
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    version: "1.0.0",
    description: "",
    definition: DEFAULT_JSON
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsedDef = JSON.parse(formData.definition);
      createProtocol.mutate({
        ...formData,
        definition: parsedDef
      }, {
        onSuccess: () => {
          toast({ title: "Protocol created successfully" });
          setOpen(false);
          setFormData({ name: "", version: "1.0.0", description: "", definition: DEFAULT_JSON });
        },
        onError: (err) => {
          toast({ title: "Error creating protocol", description: err.message, variant: "destructive" });
        }
      });
    } catch (err) {
      toast({ title: "Invalid JSON", description: "Definition must be valid JSON", variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Protocols</h1>
          <p className="text-muted-foreground mt-1">Manage enforcement schemas and logic flows.</p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="hover-elevate shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 text-primary-foreground">
              <Plus className="w-4 h-4 mr-2" />
              Create Protocol
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[600px] border-border bg-card">
            <DialogHeader>
              <DialogTitle>Create New Protocol</DialogTitle>
              <DialogDescription>
                Define a new enforcement schema with JSON definition.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Name</Label>
                  <Input 
                    required 
                    placeholder="e.g. Identity Verification" 
                    value={formData.name}
                    onChange={e => setFormData(p => ({ ...p, name: e.target.value }))}
                    className="bg-black/50"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Version</Label>
                  <Input 
                    required 
                    placeholder="1.0.0" 
                    value={formData.version}
                    onChange={e => setFormData(p => ({ ...p, version: e.target.value }))}
                    className="bg-black/50 font-mono"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Input 
                  placeholder="Optional description..." 
                  value={formData.description}
                  onChange={e => setFormData(p => ({ ...p, description: e.target.value }))}
                  className="bg-black/50"
                />
              </div>
              <div className="space-y-2">
                <Label className="flex items-center gap-2"><FileJson className="w-4 h-4 text-accent"/> Definition (JSON)</Label>
                <Textarea 
                  required 
                  rows={8}
                  value={formData.definition}
                  onChange={e => setFormData(p => ({ ...p, definition: e.target.value }))}
                  className="font-mono text-sm bg-black/80 border-accent/20 focus-visible:ring-accent"
                />
              </div>
              <div className="flex justify-end pt-4 border-t border-border">
                <Button type="submit" disabled={createProtocol.isPending} className="w-full sm:w-auto">
                  {createProtocol.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                  Save Protocol
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="glass-panel">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
          ) : !protocols?.length ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Code className="w-12 h-12 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium">No protocols found</h3>
              <p className="text-muted-foreground mt-1">Create your first protocol to begin.</p>
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-black/40">
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className="w-[100px]">ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead className="hidden md:table-cell">Description</TableHead>
                  <TableHead className="text-right">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {protocols.map((protocol) => (
                  <TableRow key={protocol.id} className="border-border/50 hover:bg-black/40 transition-colors">
                    <TableCell className="font-mono text-muted-foreground">PRT-{protocol.id}</TableCell>
                    <TableCell className="font-medium">{protocol.name}</TableCell>
                    <TableCell>
                      <span className="px-2 py-1 rounded bg-secondary/50 border border-secondary text-xs font-mono text-secondary-foreground">
                        v{protocol.version}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-muted-foreground text-sm truncate max-w-[200px]">
                      {protocol.description || "-"}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground text-sm">
                      {format(new Date(protocol.createdAt), 'MMM d, yyyy')}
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
