import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Star, AlertCircle, Loader2, Gift } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { USE_CASE_OPTIONS, COMPARISON_OPTIONS, RECOMMEND_OPTIONS, RATING_CATEGORIES } from "@shared/constants";
import { apiRequest } from "@/lib/queryClient";

export { USE_CASE_OPTIONS, COMPARISON_OPTIONS, RECOMMEND_OPTIONS, RATING_CATEGORIES };

export function ReviewGate({ sessionId, accessToken, onSubmitted }: { sessionId: number | null; accessToken: string | null; onSubmitted: () => void }) {
  const { toast } = useToast();
  const [useCase, setUseCase]           = useState("");
  const [ratings, setRatings]           = useState<Record<string, number | null>>({ accuracy: null, depth: null, usefulness: null, clarity: null, overall: null });
  const [finding, setFinding]           = useState("");
  const [comparison, setComparison]     = useState("");
  const [recommend, setRecommend]       = useState("");
  const [extra, setExtra]               = useState("");
  const [bugReport, setBugReport]       = useState("");
  const [contentFeedback, setContentFeedback] = useState("");
  const [featureRequest, setFeatureRequest]   = useState("");
  const [loading, setLoading]           = useState(false);
  const [submitted, setSubmitted]       = useState(false);
  const [validationErr, setValidationErr] = useState<string | null>(null);

  const setRating = (key: string, value: number) => setRatings(prev => ({ ...prev, [key]: value }));

  const handleSubmit = async () => {
    if (!sessionId) return setValidationErr("This review needs an active analysis session.");
    if (!useCase) return setValidationErr("Please select a use case.");
    const missingRating = RATING_CATEGORIES.find(c => !ratings[c.key]);
    if (missingRating) return setValidationErr(`Please rate "${missingRating.label}".`);
    if (finding.trim().length < 20) return setValidationErr("Please describe the most valuable finding (min 20 characters).");
    if (!comparison) return setValidationErr("Please compare this to standard AI.");
    if (!recommend) return setValidationErr("Please select a recommendation answer.");
    setValidationErr(null);
    setLoading(true);
    try {
      const review = {
        useCase,
        ratings,
        finding: finding.trim(),
        comparison,
        recommend,
        extra: extra.trim() || undefined,
      };
      const feedbackRes = await apiRequest("POST", "/api/public/feedback", {
        sessionId,
        rating: ratings.overall,
        comment: JSON.stringify(review),
      });
      const feedbackData = await feedbackRes.json().catch(() => ({}));

      const privateFeedback = [
        { category: "bug_report", description: bugReport.trim() },
        { category: "content_feedback", description: contentFeedback.trim() },
        { category: "feature_request", description: featureRequest.trim() },
      ].filter((item) => item.description.length > 0);

      if (privateFeedback.length > 0) {
        const submitted = await Promise.allSettled(
          privateFeedback.map((item) => apiRequest("POST", "/api/public/report", {
            sessionId,
            category: item.category,
            description: item.description,
            pageUrl: window.location.pathname,
          })),
        );
        if (submitted.some((result) => result.status === "rejected")) {
          toast({
            title: "Review saved, but some private feedback did not send",
            description: "Please try submitting the private details again.",
            variant: "destructive",
          });
        }
      }

      if (feedbackData.rewardGranted) {
        toast({
          title: "Bonus Use Earned!",
          description: "You earned +1 bonus use for leaving a review.",
        });
      }
      setSubmitted(true);
      onSubmitted();
    } catch (err: any) {
      setValidationErr(err?.message || "Something went wrong submitting your review. Please try again.");
    }
    finally { setLoading(false); }
  };

  if (submitted) {
    return (
      <div className="rounded-xl p-5 flex items-center gap-3 animate-fade-up" style={{ borderColor: "rgba(45,212,216,0.20)" }} data-testid="widget-review-thanks">
        <CheckCircle2 className="w-5 h-5 shrink-0" style={{ color: "rgba(45,212,216,0.92)" }} />
        <div>
          <div className="text-sm font-semibold" style={{ color: "rgba(45,212,216,0.92)" }}>Review submitted. Thank you.</div>
          <div className="text-sm text-white/55 mt-0.5">Your response helps others understand what this tool is capable of.</div>
        </div>
      </div>
    );
  }

  const fieldClass = "w-full bg-white/[0.03] border border-white/8 rounded-md px-3 py-2 text-base text-white/70 placeholder:text-white/50 focus:outline-none transition-colors";
  const selectClass = `${fieldClass} appearance-none cursor-pointer`;

  return (
    <div className="rounded-xl p-5 space-y-4 animate-fade-up" style={{ borderColor: "rgba(45,212,216,0.10)" }} data-testid="widget-review">
      <div className="flex items-start gap-3">
        <div className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5"
          style={{ border: "1px solid rgba(45,212,216,0.92)", background: "rgba(45,212,216,0.08)" }}>
          <Star className="w-3.5 h-3.5" style={{ color: "rgba(45,212,216,0.70)" }} />
        </div>
        <div>
          <div className="text-sm font-semibold text-white/70">Leave feedback</div>
          <div className="text-sm text-white/55 mt-0.5">Your honest experience helps others understand what this tool does.</div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <label className="text-sm text-white/55 uppercase tracking-widest">What did you use this for? *</label>
          <select data-testid="select-use-case" value={useCase} onChange={e => setUseCase(e.target.value)} className={selectClass} style={{ background: "rgba(255,255,255,0.03)" }}>
            <option value="" disabled>Select a category...</option>
            {USE_CASE_OPTIONS.map(o => <option key={o} value={o} style={{ background: "#0a0f1a" }}>{o}</option>)}
          </select>
        </div>

        {RATING_CATEGORIES.map(cat => (
          <div key={cat.key} className="space-y-1.5">
            <label className="text-sm text-white/55 uppercase tracking-widest">{cat.label} *</label>
            <div className="text-sm text-white/55 -mt-0.5">{cat.question}</div>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  data-testid={`review-${cat.key}-${n}`}
                  onClick={() => setRating(cat.key, n)}
                  aria-label={`Rate ${cat.label} ${n} out of 5`}
                  aria-pressed={ratings[cat.key] === n}
                  className={`flex-1 min-h-[44px] rounded-md border text-xs font-semibold transition-all duration-150 ${
                    ratings[cat.key] === n
                      ? "border"
                      : "border-white/8 bg-white/[0.02] text-white/60 hover:border-white/20 hover:text-white/70"
                  }`}
                  style={ratings[cat.key] === n ? { borderColor: "rgba(45,212,216,0.90)", background: "rgba(45,212,216,0.15)", color: "#2DD4D8" } : undefined}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-sm text-white/55 px-0.5">
              <span>{cat.low}</span><span>{cat.high}</span>
            </div>
          </div>
        ))}

        <div className="space-y-1.5">
          <label className="text-sm text-white/55 uppercase tracking-widest">Most surprising or valuable finding? * <span className="text-white/50 normal-case tracking-normal">(min 20 chars)</span></label>
          <textarea
            data-testid="input-review-finding"
            placeholder="What stood out or surprised you most about the analysis?"
            value={finding}
            onChange={e => setFinding(e.target.value)}
            rows={3}
            className={`${fieldClass} resize-none`}
          />
          <div className="text-sm text-white/50 text-right">{finding.trim().length} chars</div>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm text-white/55 uppercase tracking-widest">Compared to standard AI (no quality checks)? *</label>
          <select data-testid="select-comparison" value={comparison} onChange={e => setComparison(e.target.value)} className={selectClass} style={{ background: "rgba(255,255,255,0.03)" }}>
            <option value="" disabled>Select...</option>
            {COMPARISON_OPTIONS.map(o => <option key={o} value={o} style={{ background: "#0a0f1a" }}>{o}</option>)}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm text-white/55 uppercase tracking-widest">Would you recommend this to someone in your field? *</label>
          <div className="flex gap-2">
            {RECOMMEND_OPTIONS.map(o => (
              <button
                key={o}
                data-testid={`review-recommend-${o.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => setRecommend(o)}
                aria-label={`Recommend: ${o}`}
                aria-pressed={recommend === o}
                className={`flex-1 min-h-[44px] py-2 rounded-md border text-sm font-semibold transition-all duration-150 ${
                  recommend === o
                    ? "border"
                    : "border-white/8 bg-white/[0.02] text-white/60 hover:border-white/20 hover:text-white/70"
                }`}
                style={recommend === o ? { borderColor: "rgba(45,212,216,0.90)", background: "rgba(45,212,216,0.15)", color: "#2DD4D8" } : undefined}
              >
                {o}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm text-white/55 uppercase tracking-widest">Anything else? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
          <textarea
            data-testid="input-review-extra"
            placeholder="Any other thoughts..."
            value={extra}
            onChange={e => setExtra(e.target.value)}
            rows={2}
            className={`${fieldClass} resize-none`}
          />
        </div>

        <div className="pt-2 border-t border-white/5 space-y-3">
          <div className="text-sm text-white/55 uppercase tracking-widest">Additional feedback <span className="text-white/55 normal-case tracking-normal">(all optional)</span></div>

          <div className="space-y-1.5">
            <label className="text-sm text-white/55 uppercase tracking-widest">Did you experience any bugs? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
            <textarea
              data-testid="input-review-bug-report"
              placeholder="Any glitches, errors, or things that didn't work right..."
              value={bugReport}
              onChange={e => setBugReport(e.target.value)}
              rows={2}
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm text-white/55 uppercase tracking-widest">Thoughts on the delivery content or the system itself? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
            <textarea
              data-testid="input-review-content-feedback"
              placeholder="Feedback on the quality/relevance of what was delivered and how the tool works..."
              value={contentFeedback}
              onChange={e => setContentFeedback(e.target.value)}
              rows={2}
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm text-white/55 uppercase tracking-widest">What would you like to see added or changed? <span className="text-white/50 normal-case tracking-normal">(optional)</span></label>
            <textarea
              data-testid="input-review-feature-request"
              placeholder="Feature requests, improvement ideas, things you wish were different..."
              value={featureRequest}
              onChange={e => setFeatureRequest(e.target.value)}
              rows={2}
              className={`${fieldClass} resize-none`}
            />
          </div>
        </div>
      </div>

      {validationErr && (
        <div className="flex items-center gap-2 text-sm text-yellow-400/70 bg-yellow-950/20 border border-yellow-500/20 rounded-md px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          {validationErr}
        </div>
      )}

      <Button
        data-testid="button-submit-review"
        onClick={handleSubmit}
        disabled={loading}
        className="w-full font-orbitron text-sm tracking-widest"
        style={{ background: "#2DD4D8", color: "#0b0f14", boxShadow: "0 0 16px rgba(45,212,216,0.20)" }}
      >
        {loading ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Submitting...</> : "SUBMIT REVIEW"}
      </Button>
    </div>
  );
}
