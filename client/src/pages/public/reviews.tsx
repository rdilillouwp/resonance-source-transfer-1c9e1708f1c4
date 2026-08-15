import { useState, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Loader2, Star, Heart } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import { RATING_CATEGORIES } from "@shared/constants";

interface ReviewRecord {
  id: number;
  sessionId: number | null;
  rating: number;
  comment: string | null;
  createdAt: string;
}

function ReviewsContent() {
  const { data: reviews = [], isLoading } = useQuery<ReviewRecord[]>({
    queryKey: ["/api/public/reviews"],
  });

  const parsed = useMemo(() => reviews.map(r => {
    try {
      const answers = r.comment ? JSON.parse(r.comment) : null;
      return { ...r, answers };
    } catch {
      return { ...r, answers: null };
    }
  }), [reviews]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-7 h-7 rounded-md flex items-center justify-center"
          style={{ border: "1px solid rgba(45,212,216,0.92)", background: "rgba(45,212,216,0.08)" }}>
          <Star className="w-3.5 h-3.5" style={{ color: "rgba(45,212,216,0.70)" }} />
        </div>
        <div>
          <div className="text-sm font-semibold text-foreground/70">Early-Access Reviews</div>
          <div className="text-sm text-white/40">Real feedback from early-access users testing RESONANCE</div>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-xs text-white/40">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading reviews...
        </div>
      )}

      {!isLoading && parsed.length === 0 && (
        <div className="rounded-xl p-6 text-center space-y-2">
          <Star className="w-6 h-6 text-white/30 mx-auto" />
          <div className="text-xs text-white/40">No reviews yet — be the first! After running an analysis, come back here to share what you thought. We welcome feedback on quality, speed, or anything else.</div>
        </div>
      )}

      <div className="space-y-3">
        {parsed.map((r) => (
          <div key={r.id} className="rounded-xl p-4 space-y-3 border-white/5" data-testid={`card-review-${r.id}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map(n => (
                  <Star key={n} className={`w-3 h-3 ${n <= r.rating ? "text-amber-400 fill-amber-400" : "text-white/25"}`} />
                ))}
                <span className="text-sm text-white/40 ml-1">{r.rating}/5</span>
              </div>
              <span className="text-sm text-white/35 shrink-0">
                {new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              </span>
            </div>

            {r.answers ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {r.answers.useCase && (
                    <span className="text-sm px-2 py-0.5 rounded" style={{ background: "rgba(45,212,216,0.10)", border: "1px solid rgba(45,212,216,0.20)", color: "rgba(45,212,216,0.70)" }}>
                      {r.answers.useCase}
                    </span>
                  )}
                  {r.answers.recommend && (
                    <span className={`text-sm px-2 py-0.5 rounded border ${
                      r.answers.recommend === "Absolutely" || r.answers.recommend === "Yes" ? "bg-[#2DD4D8]/10 border-[#2DD4D8]/25 text-[#2DD4D8]/70"
                      : r.answers.recommend === "No" || r.answers.recommend === "Probably not" ? "bg-red-950/30 border-red-500/25 text-red-400/70"
                      : "bg-white/[0.03] border-white/10 text-muted-foreground"
                    }`}>
                      Would recommend: {r.answers.recommend}
                    </span>
                  )}
                </div>
                {r.answers.ratings && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid={`ratings-breakdown-${r.id}`}>
                    {RATING_CATEGORIES.map(cat => {
                      const val = r.answers.ratings[cat.key];
                      if (val == null) return null;
                      return (
                        <div key={cat.key} className="flex items-center gap-1.5">
                          <span className="text-white/45">{cat.label}:</span>
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map(n => (
                              <div
                                key={n}
                                className="w-2.5 h-2.5 rounded-sm"
                                style={{
                                  background: n <= val ? "rgba(45,212,216,0.70)" : "rgba(255,255,255,0.08)",
                                  border: n <= val ? "1px solid rgba(45,212,216,0.50)" : "1px solid rgba(255,255,255,0.06)",
                                }}
                              />
                            ))}
                          </div>
                          <span className="text-muted-foreground">{val}/5</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {r.answers.finding && (
                  <div className="text-xs text-foreground/70 leading-relaxed pl-3 italic" style={{ borderLeft: "2px solid rgba(45,212,216,0.20)" }}>
                    "{r.answers.finding}"
                  </div>
                )}
                {r.answers.comparison && (
                  <div className="text-sm text-white/45">
                    vs. standard AI: <span className="text-muted-foreground">{r.answers.comparison}</span>
                  </div>
                )}
                {r.answers.bugReport && (
                  <div className="text-[12px] text-muted-foreground leading-relaxed pl-3" style={{ borderLeft: "2px solid rgba(239,68,68,0.25)" }}>
                    <span className="text-[10px] font-mono text-red-400/60 uppercase tracking-wider">Bug Report:</span>
                    <div className="mt-0.5 text-muted-foreground">{r.answers.bugReport}</div>
                  </div>
                )}
                {r.answers.contentFeedback && (
                  <div className="text-[12px] text-muted-foreground leading-relaxed pl-3" style={{ borderLeft: "2px solid rgba(56,189,248,0.25)" }}>
                    <span className="text-[10px] font-mono text-blue-400/60 uppercase tracking-wider">Content/System Feedback:</span>
                    <div className="mt-0.5 text-muted-foreground">{r.answers.contentFeedback}</div>
                  </div>
                )}
                {r.answers.featureRequest && (
                  <div className="text-[12px] text-muted-foreground leading-relaxed pl-3" style={{ borderLeft: "2px solid rgba(34,197,94,0.25)" }}>
                    <span className="text-[10px] font-mono text-green-400/60 uppercase tracking-wider">Feature Request:</span>
                    <div className="mt-0.5 text-muted-foreground">{r.answers.featureRequest}</div>
                  </div>
                )}
              </div>
            ) : (
              r.comment && <div className="text-xs text-muted-foreground leading-relaxed">{r.comment}</div>
            )}
          </div>
        ))}
      </div>

      <div className="pt-2" data-testid="section-support-divider">
        <div className="h-px mb-4" style={{ background: "rgba(45,212,216,0.10)" }} />
        <div className="text-[10px] font-mono uppercase tracking-[0.2em] mb-4" style={{ color: "rgba(45,212,216,0.40)" }}>
          Support Development
        </div>
      </div>

      <div className="rounded-xl p-5 text-center space-y-3" data-testid="panel-support">
        <Heart className="w-5 h-5 mx-auto" style={{ color: "rgba(45,212,216,0.88)" }} />
        <div className="text-xs text-muted-foreground leading-relaxed">
          If this analysis revealed something valuable, consider supporting its development.
        </div>
        <a
          href="https://www.paypal.com/donate/?hosted_button_id=6E2S22X7S7QZY"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="link-support"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg font-orbitron text-[12px] tracking-widest font-bold transition-all duration-200 hover:scale-[1.02]"
          style={{
            background: "linear-gradient(135deg, rgba(45,212,216,0.18) 0%, rgba(225,29,72,0.12) 100%)",
            border: "1px solid rgba(45,212,216,0.88)",
            color: "rgba(45,212,216,0.90)",
            boxShadow: "0 0 20px rgba(45,212,216,0.10), inset 0 1px 0 rgba(45,212,216,0.12)",
          }}
        >
          <Heart className="w-3 h-3" />
          SHOW YOUR SUPPORT
        </a>
        <div className="text-sm text-white/40 leading-relaxed pt-1" style={{ maxWidth: "320px", margin: "0 auto" }} data-testid="text-environmental-message">
          A portion of all contributions and proceeds is directed toward water preservation, renewable energy initiatives, and environmental causes related to AI's resource footprint.
        </div>
      </div>
    </div>
  );
}

export default function ReviewsPage() {
  return (
    <div className="min-h-[100dvh] bg-[#0B0D10] text-[#F5F6F7]">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6" data-testid="main-reviews">
        <ReviewsContent />
        <LegalFooterLinks />
        <PatentNoticeFooter />
      </main>
    </div>
  );
}
