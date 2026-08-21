import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock3, Lightbulb, Loader2, MessageSquare, Wrench } from "lucide-react";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

type FeedbackCategory = "bug_report" | "content_feedback" | "feature_request";
type ReportStatus = "open" | "investigating" | "resolved" | "dismissed";

interface PrivateFeedback {
  id: number;
  sessionId: number | null;
  category: FeedbackCategory;
  description: string | null;
  status: ReportStatus;
  adminNote: string | null;
  createdAt: string;
}

interface ReportsResponse {
  reports: PrivateFeedback[];
  total: number;
}

const CATEGORY_DETAILS: Record<FeedbackCategory, { label: string; icon: typeof Wrench }> = {
  bug_report: { label: "Bug report", icon: Wrench },
  content_feedback: { label: "Product feedback", icon: MessageSquare },
  feature_request: { label: "Feature request", icon: Lightbulb },
};

function FeedbackCard({ feedback }: { feedback: PrivateFeedback }) {
  const { toast } = useToast();
  const [note, setNote] = useState(feedback.adminNote ?? "");
  const update = useMutation({
    mutationFn: async (data: { status?: ReportStatus; adminNote?: string }) => {
      const response = await adminFetch(`/api/admin/reports/${feedback.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error("Failed to update feedback");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/private-feedback"] });
      toast({ title: "Feedback updated" });
    },
    onError: () => toast({ title: "Feedback update failed", variant: "destructive" }),
  });
  const details = CATEGORY_DETAILS[feedback.category];
  const Icon = details.icon;

  return (
    <Card data-testid={`card-private-feedback-${feedback.id}`}>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon className="h-4 w-4 text-primary" />
            <Badge variant="outline">{details.label}</Badge>
            <Badge variant={feedback.status === "resolved" ? "default" : "secondary"}>{feedback.status}</Badge>
          </div>
          <span className="text-xs text-muted-foreground">{new Date(feedback.createdAt).toLocaleString()}</span>
        </div>

        <p className="whitespace-pre-wrap text-sm text-foreground/85">{feedback.description || "No description provided."}</p>

        <div className="space-y-2 border-t pt-4">
          <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Private admin note</label>
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Add follow-up notes…"
            className="min-h-20"
            data-testid={`textarea-feedback-note-${feedback.id}`}
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => update.mutate({ adminNote: note })} disabled={update.isPending}>
              Save note
            </Button>
            {(["investigating", "resolved", "dismissed"] as const)
              .filter((status) => status !== feedback.status)
              .map((status) => (
                <Button key={status} size="sm" variant="outline" onClick={() => update.mutate({ status })} disabled={update.isPending}>
                  Mark {status}
                </Button>
              ))}
            {feedback.status !== "open" && (
              <Button size="sm" variant="outline" onClick={() => update.mutate({ status: "open" })} disabled={update.isPending}>
                Reopen
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function AdminFeedback() {
  const [statusFilter, setStatusFilter] = useState<ReportStatus | "all">("open");
  const { data: feedback = [], isLoading } = useQuery<PrivateFeedback[]>({
    queryKey: ["/api/admin/private-feedback"],
    queryFn: async () => {
      const categories: FeedbackCategory[] = ["bug_report", "content_feedback", "feature_request"];
      const responses = await Promise.all(categories.map(async (category) => {
        const response = await adminFetch(`/api/admin/reports?category=${category}&limit=200`);
        if (!response.ok) throw new Error("Failed to load private feedback");
        return response.json() as Promise<ReportsResponse>;
      }));
      return responses
        .flatMap((response) => response.reports)
        .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    },
  });

  const filteredFeedback = useMemo(
    () => feedback.filter((item) => statusFilter === "all" || item.status === statusFilter),
    [feedback, statusFilter],
  );

  return (
    <div className="space-y-6 p-6" data-testid="page-admin-feedback">
      <WolfPageHeader
        title="Feedback"
        subtitle="Private bug reports, product feedback, and feature requests. These entries are never public reviews."
        icon={MessageSquare}
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          {(["open", "investigating", "resolved", "dismissed", "all"] as const).map((status) => (
            <Button
              key={status}
              size="sm"
              variant={statusFilter === status ? "default" : "outline"}
              onClick={() => setStatusFilter(status)}
              data-testid={`button-feedback-filter-${status}`}
            >
              {status === "all" ? "All feedback" : status}
            </Button>
          ))}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading private feedback…</div>
      ) : filteredFeedback.length === 0 ? (
        <Card><CardContent className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground"><AlertCircle className="h-4 w-4" /> No private feedback in this view.</CardContent></Card>
      ) : (
        <div className="space-y-4">
          {filteredFeedback.map((feedbackItem) => <FeedbackCard key={feedbackItem.id} feedback={feedbackItem} />)}
        </div>
      )}
    </div>
  );
}