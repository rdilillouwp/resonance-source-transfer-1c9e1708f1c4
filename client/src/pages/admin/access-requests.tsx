import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle2, XCircle, Clock, User, Mail, Building2,
  Copy, Eye, Key, Shield, UserPlus,
} from "lucide-react";

type AccessRequest = {
  id: number;
  fullName: string;
  email: string;
  company: string | null;
  reason: string;
  status: string;
  adminNote: string | null;
  inviteCodeId: number | null;
  ip: string | null;
  reviewedAt: string | null;
  createdAt: string;
  referredBy: string | null;
};

export default function AccessRequests() {
  const { toast } = useToast();
  const [filter, setFilter] = useState<string>("pending");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [adminNote, setAdminNote] = useState("");
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);

  const { data: requests = [], isLoading } = useQuery<AccessRequest[]>({
    queryKey: ["/api/admin/access-requests", filter],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/access-requests?status=${filter}`);
      return res.json();
    },
  });

  const { data: selectedDetail } = useQuery<AccessRequest>({
    queryKey: ["/api/admin/access-requests", selectedId],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/access-requests/${selectedId}`);
      return res.json();
    },
    enabled: selectedId !== null,
  });

  const approveMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/access-requests/${id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: adminNote || undefined }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "Failed to approve");
      }
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedCode(data.inviteCode);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/access-requests"] });
      toast({ title: "Request approved", description: "Invite code generated." });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/access-requests/${id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: adminNote || undefined }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || "Failed to reject");
      }
      return res.json();
    },
    onSuccess: () => {
      setRejectDialogOpen(false);
      setAdminNote("");
      queryClient.invalidateQueries({ queryKey: ["/api/admin/access-requests"] });
      toast({ title: "Request rejected" });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const statusBadge = (status: string) => {
    switch (status) {
      case "pending": return <Badge variant="outline" className="text-yellow-600 border-yellow-600" data-testid="badge-status-pending"><Clock className="w-3 h-3 mr-1" />Pending</Badge>;
      case "approved": return <Badge variant="outline" className="text-green-600 border-green-600" data-testid="badge-status-approved"><CheckCircle2 className="w-3 h-3 mr-1" />Approved</Badge>;
      case "rejected": return <Badge variant="outline" className="text-red-600 border-red-600" data-testid="badge-status-rejected"><XCircle className="w-3 h-3 mr-1" />Rejected</Badge>;
      default: return <Badge variant="outline">{status}</Badge>;
    }
  };

  const [showAllCards, setShowAllCards] = useState(false);
  const CARD_LIMIT = 10;
  const displayRequests = showAllCards ? requests : requests.slice(0, CARD_LIMIT);
  const hasMoreCards = requests.length > CARD_LIMIT;

  return (
    <div className="space-y-8" data-testid="page-access-requests">
      <WolfPageHeader title="Access Requests" subtitle="Review and approve user requests for runtime access" icon={Shield} />
      <SectionHelper text="Review incoming access requests and approve or reject them. Approved requests generate an invite code." />
      <div className="flex items-center justify-end">
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-[160px]" data-testid="select-filter-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <p className="text-muted-foreground">Loading...</p>
      ) : requests.length === 0 ? (
        <p className="text-muted-foreground" data-testid="text-no-requests">No {filter} requests.</p>
      ) : (
        <div className="grid gap-4">
          {displayRequests.map((req) => (
            <Card key={req.id} className="cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setSelectedId(req.id)} data-testid={`card-access-request-${req.id}`}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-muted-foreground" />
                      <span className="font-medium" data-testid={`text-name-${req.id}`}>{req.fullName}</span>
                      {statusBadge(req.status)}
                      {req.referredBy && (
                        <Badge variant="outline" className="text-emerald-600 border-emerald-600 text-[10px]" data-testid={`badge-referred-${req.id}`}>
                          <UserPlus className="w-3 h-3 mr-0.5" />Referred
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{req.email}</span>
                      {req.company && <span className="flex items-center gap-1"><Building2 className="w-3 h-3" />{req.company}</span>}
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-2">{req.reason}</p>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(req.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          {hasMoreCards && !showAllCards && (
            <button className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors py-2" onClick={() => setShowAllCards(true)} data-testid="button-show-all-access-requests">
              Show all {requests.length} requests
            </button>
          )}
          {showAllCards && hasMoreCards && (
            <button className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors py-2" onClick={() => setShowAllCards(false)} data-testid="button-collapse-access-requests">
              Show fewer
            </button>
          )}
        </div>
      )}

      {selectedDetail && (
        <Dialog open={selectedId !== null && !rejectDialogOpen} onOpenChange={(open) => { if (!open) { setSelectedId(null); setGeneratedCode(null); setAdminNote(""); } }}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2" data-testid="text-detail-title">
                <Eye className="w-5 h-5" />
                Request from {selectedDetail.fullName}
              </DialogTitle>
              <DialogDescription className="sr-only">Detailed view of this access request, including approval and rejection actions.</DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Email</label>
                  <p className="text-sm" data-testid="text-detail-email">{selectedDetail.email}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Company</label>
                  <p className="text-sm" data-testid="text-detail-company">{selectedDetail.company || "-"}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">IP Address</label>
                  <p className="text-sm font-mono" data-testid="text-detail-ip">{selectedDetail.ip || "-"}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Status</label>
                  <div>{statusBadge(selectedDetail.status)}</div>
                </div>
                {selectedDetail.referredBy && (
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">Referred By</label>
                    <p className="text-sm font-mono flex items-center gap-1" data-testid="text-detail-referred-by">
                      <UserPlus className="w-3 h-3 text-emerald-600" />
                      {selectedDetail.referredBy}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground">Reason for Access</label>
                <p className="text-sm whitespace-pre-wrap bg-muted/50 p-3 rounded-md" data-testid="text-detail-reason">{selectedDetail.reason}</p>
              </div>

              {selectedDetail.adminNote && (
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Admin Note</label>
                  <p className="text-sm text-muted-foreground">{selectedDetail.adminNote}</p>
                </div>
              )}

              {generatedCode && (
                <Card className="border-green-600">
                  <CardContent className="p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Key className="w-4 h-4 text-green-600" />
                      <span className="font-medium text-green-600">Invite Code Generated</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="bg-muted p-2 rounded text-sm flex-1 break-all font-mono tracking-wider" data-testid="text-generated-invite-code">{generatedCode}</code>
                      <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(generatedCode); toast({ title: "Copied" }); }} data-testid="button-copy-invite-code">
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">Copy this code and share it with the requester.</p>
                  </CardContent>
                </Card>
              )}
            </div>

            {selectedDetail.status === "pending" && !generatedCode && (
              <DialogFooter className="gap-2">
                <Button variant="destructive" onClick={() => { setAdminNote(""); setRejectDialogOpen(true); }} data-testid="button-reject-access">
                  <XCircle className="w-4 h-4 mr-1" />Reject
                </Button>
                <Button onClick={() => { if (selectedId) { approveMutation.mutate(selectedId); } }} disabled={approveMutation.isPending} data-testid="button-approve-access">
                  <CheckCircle2 className="w-4 h-4 mr-1" />{approveMutation.isPending ? "Approving..." : "Approve & Generate Code"}
                </Button>
              </DialogFooter>
            )}
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Access Request</DialogTitle>
            <DialogDescription>Optionally include a reason that will be sent to the requester.</DialogDescription>
          </DialogHeader>
          <div>
            <label className="text-sm font-medium">Reason (optional)</label>
            <Textarea value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="Optional rejection reason..." data-testid="textarea-reject-note" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectDialogOpen(false)} data-testid="button-cancel-reject">Cancel</Button>
            <Button variant="destructive" onClick={() => { if (selectedId) rejectMutation.mutate(selectedId); }} disabled={rejectMutation.isPending} data-testid="button-confirm-reject">
              {rejectMutation.isPending ? "Rejecting..." : "Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
