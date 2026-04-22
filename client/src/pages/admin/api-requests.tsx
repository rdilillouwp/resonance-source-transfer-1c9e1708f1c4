import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle2, XCircle, Clock, User, Mail, Building2, FileText,
  Globe, Shield, Key, AlertTriangle, Copy, Eye,
} from "lucide-react";

type ApiAccessRequest = {
  id: number;
  fullName: string;
  email: string;
  company: string | null;
  useCase: string;
  expectedVolume: string | null;
  usageType: string;
  referralSource: string | null;
  inviteCodeId: number | null;
  ip: string | null;
  status: string;
  adminNote: string | null;
  orgId: number | null;
  reviewedAt: string | null;
  createdAt: string;
};

type ProtocolTier = {
  id: number;
  slug: string;
  name: string;
  phaseRange: string;
  creditCost: number;
};

export default function ApiRequests() {
  const { toast } = useToast();
  const [filter, setFilter] = useState<string>("pending");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [adminNote, setAdminNote] = useState("");
  const [selectedTier, setSelectedTier] = useState("standard");
  const [monthlyCredits, setMonthlyCredits] = useState("100");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);

  const { data: requests = [], isLoading } = useQuery<ApiAccessRequest[]>({
    queryKey: ["/api/admin/api-access-requests", filter],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/api-access-requests?status=${filter}`);
      return res.json();
    },
  });

  const { data: tiers = [] } = useQuery<ProtocolTier[]>({
    queryKey: ["/api/admin/protocol-tiers"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/protocol-tiers");
      return res.json();
    },
  });

  const { data: selectedDetail } = useQuery<{ request: ApiAccessRequest; userIntel: any }>({
    queryKey: ["/api/admin/api-access-requests", selectedId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/admin/api-access-requests/${selectedId}`);
      return res.json();
    },
    enabled: selectedId !== null,
  });

  const approveMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("POST", `/api/admin/api-access-requests/${id}/approve`, {
        tierSlug: selectedTier,
        monthlyCredits: parseInt(monthlyCredits, 10),
        note: adminNote || undefined,
      });
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedKey(data.apiKey);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/api-access-requests"] });
      toast({ title: "Request approved", description: `Organization created. API key generated.` });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("POST", `/api/admin/api-access-requests/${id}/reject`, {
        note: adminNote || undefined,
      });
      return res.json();
    },
    onSuccess: () => {
      setRejectDialogOpen(false);
      setAdminNote("");
      queryClient.invalidateQueries({ queryKey: ["/api/admin/api-access-requests"] });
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
    <div className="space-y-8 p-6" data-testid="page-api-requests">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-page-title">API Access Requests</h1>
          <p className="text-sm text-muted-foreground mt-1">Review and manage API access applications from organizations</p>
        </div>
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
            <Card key={req.id} className="cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setSelectedId(req.id)} data-testid={`card-request-${req.id}`}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <User className="w-4 h-4 text-muted-foreground" />
                      <span className="font-medium" data-testid={`text-name-${req.id}`}>{req.fullName}</span>
                      {statusBadge(req.status)}
                    </div>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground min-w-0 flex-wrap">
                      <span className="flex items-center gap-1 min-w-0"><Mail className="w-3 h-3 shrink-0" /><span className="truncate max-w-[200px]">{req.email}</span></span>
                      {req.company && <span className="flex items-center gap-1 min-w-0"><Building2 className="w-3 h-3 shrink-0" /><span className="truncate max-w-[150px]">{req.company}</span></span>}
                      <span className="flex items-center gap-1"><Globe className="w-3 h-3 shrink-0" />{req.usageType}</span>
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-2">{req.useCase}</p>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(req.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          {hasMoreCards && !showAllCards && (
            <button className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors py-2" onClick={() => setShowAllCards(true)} data-testid="button-show-all-api-requests">
              Show all {requests.length} requests
            </button>
          )}
          {showAllCards && hasMoreCards && (
            <button className="text-xs font-mono text-muted-foreground hover:text-foreground transition-colors py-2" onClick={() => setShowAllCards(false)} data-testid="button-collapse-api-requests">
              Show fewer
            </button>
          )}
        </div>
      )}

      {selectedDetail && (
        <Dialog open={selectedId !== null && !approveDialogOpen && !rejectDialogOpen} onOpenChange={(open) => { if (!open) { setSelectedId(null); setGeneratedKey(null); } }}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2" data-testid="text-detail-title">
                <Eye className="w-5 h-5" />
                Request from {selectedDetail.request.fullName}
              </DialogTitle>
              <DialogDescription className="sr-only">Detailed view of the API access request, including approval and rejection actions.</DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Email</label>
                  <p className="text-sm" data-testid="text-detail-email">{selectedDetail.request.email}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Company</label>
                  <p className="text-sm" data-testid="text-detail-company">{selectedDetail.request.company || "-"}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Usage Type</label>
                  <p className="text-sm" data-testid="text-detail-usage-type">{selectedDetail.request.usageType}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Expected Volume</label>
                  <p className="text-sm" data-testid="text-detail-volume">{selectedDetail.request.expectedVolume || "-"}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Referral Source</label>
                  <p className="text-sm">{selectedDetail.request.referralSource || "-"}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Status</label>
                  <div>{statusBadge(selectedDetail.request.status)}</div>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-muted-foreground">Use Case</label>
                <p className="text-sm whitespace-pre-wrap bg-muted/50 p-3 rounded-md" data-testid="text-detail-use-case">{selectedDetail.request.useCase}</p>
              </div>

              {selectedDetail.userIntel && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Shield className="w-4 h-4" />
                      User Intelligence
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>IP: <span className="font-mono" data-testid="text-intel-ip">{selectedDetail.userIntel.ip}</span></div>
                      <div>Total Sessions: <span className="font-medium" data-testid="text-intel-total-sessions">{selectedDetail.userIntel.totalSessions}</span></div>
                      <div>Completed: <span className="text-green-600">{selectedDetail.userIntel.completedSessions}</span></div>
                      <div>Hardlocked: <span className="text-red-600">{selectedDetail.userIntel.hardlockedSessions}</span></div>
                      <div>Failed: <span className="text-yellow-600">{selectedDetail.userIntel.failedSessions}</span></div>
                      {selectedDetail.userIntel.inviteCodeSessions !== undefined && (
                        <div>Invite Code Sessions: {selectedDetail.userIntel.inviteCodeSessions}</div>
                      )}
                    </div>
                    {selectedDetail.userIntel.firstSeen && (
                      <div className="text-xs text-muted-foreground">
                        First seen: {new Date(selectedDetail.userIntel.firstSeen).toLocaleString()} | Last seen: {new Date(selectedDetail.userIntel.lastSeen).toLocaleString()}
                      </div>
                    )}
                    {selectedDetail.userIntel.banned && (
                      <div className="flex items-center gap-1 text-red-600">
                        <AlertTriangle className="w-3 h-3" />
                        Banned ({selectedDetail.userIntel.banPermanent ? "permanent" : "temporary"}), {selectedDetail.userIntel.offenseCount} offense(s)
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {generatedKey && (
                <Card className="border-green-600">
                  <CardContent className="p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Key className="w-4 h-4 text-green-600" />
                      <span className="font-medium text-green-600">API Key Generated</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="bg-muted p-2 rounded text-xs flex-1 break-all font-mono" data-testid="text-generated-api-key">{generatedKey}</code>
                      <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(generatedKey); toast({ title: "Copied" }); }} data-testid="button-copy-key">
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">This key is shown only once. Copy it now.</p>
                  </CardContent>
                </Card>
              )}
            </div>

            {selectedDetail.request.status === "pending" && !generatedKey && (
              <DialogFooter className="gap-2">
                <Button variant="destructive" onClick={() => { setAdminNote(""); setRejectDialogOpen(true); }} data-testid="button-reject">
                  <XCircle className="w-4 h-4 mr-1" />Reject
                </Button>
                <Button onClick={() => { setAdminNote(""); setApproveDialogOpen(true); }} data-testid="button-approve">
                  <CheckCircle2 className="w-4 h-4 mr-1" />Approve
                </Button>
              </DialogFooter>
            )}
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={approveDialogOpen} onOpenChange={setApproveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve API Access</DialogTitle>
            <DialogDescription>Choose a tier and monthly credit allowance for this API key.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Tier</label>
              <Select value={selectedTier} onValueChange={setSelectedTier}>
                <SelectTrigger data-testid="select-approve-tier">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tiers.map((t) => (
                    <SelectItem key={t.slug} value={t.slug}>
                      {t.name} (phases {t.phaseRange}, {t.creditCost} credits/run)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm font-medium">Monthly Credits</label>
              <input
                type="number"
                value={monthlyCredits}
                onChange={(e) => setMonthlyCredits(e.target.value)}
                className="w-full mt-1 px-3 py-2 border rounded-md text-sm"
                data-testid="input-monthly-credits"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Note (optional)</label>
              <Textarea value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="Optional note..." data-testid="textarea-approve-note" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveDialogOpen(false)} data-testid="button-cancel-approve">Cancel</Button>
            <Button onClick={() => { if (selectedId) { approveMutation.mutate(selectedId); setApproveDialogOpen(false); } }} disabled={approveMutation.isPending} data-testid="button-confirm-approve">
              {approveMutation.isPending ? "Approving..." : "Approve & Generate Key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject API Access Request</DialogTitle>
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
