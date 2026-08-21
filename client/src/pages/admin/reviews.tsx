import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock3, EyeOff, Loader2, Star } from "lucide-react";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { RATING_CATEGORIES } from "@shared/constants";

type PublicationStatus = "pending" | "published" | "hidden";

interface SafeReviewContent {
  useCase?: string;
  ratings?: Record<string, number>;
  finding?: string;
  comparison?: string;
  recommend?: string;
  extra?: string;
  comment?: string;
}

interface AdminReview {
  id: number;
  rating: number;
  review: SafeReviewContent | null;
  publicationStatus: PublicationStatus;
  moderatedAt: string | null;
  createdAt: string;
}

const STATUS_LABEL: Record<PublicationStatus, string> = {
  pending: "Pending review",
  published: "Public",
  hidden: "Hidden",
};

const STATUS_STYLE: Record<PublicationStatus, string> = {
  pending: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  published: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  hidden: "border-zinc-400/25 bg-zinc-400/10 text-zinc-300",
};

function ReviewDetails({ review }: { review: SafeReviewContent | null }) {
  if (!review) {
    return <p className="text-sm text-muted-foreground">No review-safe content is available. This record cannot be published.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {review.useCase && <Badge variant="outline">{review.useCase}</Badge>}
        {review.recommend && <Badge variant="outline">Would recommend: {review.recommend}</Badge>}
      </div>
      {review.finding && <p className="border-l-2 border-primary/30 pl-3 text-sm italic text-foreground/85">“{review.finding}”</p>}
      {review.comparison && <p className="text-sm text-muted-foreground">Compared to standard AI: {review.comparison}</p>}
      {review.extra && <p className="text-sm text-muted-foreground">{review.extra}</p>}
      {review.comment && <p className="text-sm text-muted-foreground">{review.comment}</p>}
      {review.ratings && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {RATING_CATEGORIES.map((category) => (
            review.ratings?.[category.key] != null
              ? <span key={category.key}>{category.label}: {review.ratings[category.key]}/5</span>
              : null
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminReviews() {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<PublicationStatus | "all">("pending");
  const { data: reviews = [], isLoading } = useQuery<AdminReview[]>({
    queryKey: ["/api/admin/reviews"],
    queryFn: async () => {
      const response = await adminFetch("/api/admin/reviews");
      if (!response.ok) throw new Error("Failed to load reviews");
      return response.json();
    },
  });

  const moderation = useMutation({
    mutationFn: async ({ id, publicationStatus }: { id: number; publicationStatus: PublicationStatus }) => {
      const response = await adminFetch(`/api/admin/reviews/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicationStatus }),
      });
      if (!response.ok) throw new Error("Failed to update review");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/reviews"] });
      queryClient.invalidateQueries({ queryKey: ["/api/public/reviews"] });
      toast({ title: "Review status updated" });
    },
    onError: () => toast({ title: "Review update failed", variant: "destructive" }),
  });

  const filteredReviews = useMemo(
    () => reviews.filter((review) => statusFilter === "all" || review.publicationStatus === statusFilter),
    [reviews, statusFilter],
  );

  return (
    <div className="space-y-6 p-6" data-testid="page-admin-reviews">
      <WolfPageHeader
        title="Reviews"
        subtitle="Approve only the review-safe details that should be shown publicly."
        icon={Star}
      />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          {(["pending", "published", "hidden", "all"] as const).map((status) => (
            <Button
              key={status}
              size="sm"
              variant={statusFilter === status ? "default" : "outline"}
              onClick={() => setStatusFilter(status)}
              data-testid={`button-review-filter-${status}`}
            >
              {status === "all" ? "All reviews" : STATUS_LABEL[status]}
            </Button>
          ))}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading reviews…</div>
      ) : filteredReviews.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No reviews in this view.</CardContent></Card>
      ) : (
        <div className="space-y-4">
          {filteredReviews.map((review) => (
            <Card key={review.id} data-testid={`card-admin-review-${review.id}`}>
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <div className="flex">
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <Star key={rating} className={`h-4 w-4 ${rating <= review.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} />
                      ))}
                    </div>
                    <span className="text-sm text-muted-foreground">{review.rating}/5</span>
                    <Badge className={STATUS_STYLE[review.publicationStatus]}>{STATUS_LABEL[review.publicationStatus]}</Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">{new Date(review.createdAt).toLocaleString()}</span>
                </div>

                <ReviewDetails review={review.review} />

                <div className="flex flex-wrap gap-2 border-t pt-4">
                  <Button
                    size="sm"
                    onClick={() => moderation.mutate({ id: review.id, publicationStatus: "published" })}
                    disabled={!review.review || moderation.isPending || review.publicationStatus === "published"}
                    data-testid={`button-publish-review-${review.id}`}
                  >
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Publish
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => moderation.mutate({ id: review.id, publicationStatus: "pending" })}
                    disabled={moderation.isPending || review.publicationStatus === "pending"}
                    data-testid={`button-pending-review-${review.id}`}
                  >
                    <Clock3 className="mr-1.5 h-3.5 w-3.5" /> Keep private
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => moderation.mutate({ id: review.id, publicationStatus: "hidden" })}
                    disabled={moderation.isPending || review.publicationStatus === "hidden"}
                    data-testid={`button-hide-review-${review.id}`}
                  >
                    <EyeOff className="mr-1.5 h-3.5 w-3.5" /> Hide
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}