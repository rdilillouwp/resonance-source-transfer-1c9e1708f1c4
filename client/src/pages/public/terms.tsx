import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { PATENT_NOTICE_FULL } from "@shared/constants";

type AuthStatus = {
  authenticated: boolean;
  sessionId?: number;
};

type TermsStatus = {
  accepted: boolean;
  acceptedAt: string | null;
};

export default function TermsPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [checkboxChecked, setCheckboxChecked] = useState(false);
  const params = new URLSearchParams(window.location.search);
  const selectedPlan = params.get("plan");

  const { data: authStatus } = useQuery<AuthStatus>({
    queryKey: ["/api/public/auth-status"],
  });
  const hasSession = authStatus?.authenticated === true;

  const { data: termsStatus } = useQuery<TermsStatus>({
    queryKey: ["/api/public/terms-status"],
    enabled: hasSession,
    retry: false,
  });

  const acceptTermsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/public/accept-terms", {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Terms accepted", description: "You have accepted the Terms of Agreement." });
      queryClient.invalidateQueries({ queryKey: ["/api/public/terms-status"] });
      if (selectedPlan) {
        setLocation(`/pricing?plan=${selectedPlan}&termsAccepted=true`);
      }
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message || "Failed to accept terms.", variant: "destructive" });
    },
  });

  const handleAcceptTerms = () => {
    if (hasSession) {
      acceptTermsMutation.mutate();
    } else {
      if (selectedPlan) {
        setLocation(`/pricing?plan=${selectedPlan}`);
      } else {
        setLocation("/pricing");
      }
    }
  };

  const alreadyAccepted = termsStatus?.accepted === true;

  return (
    <div
      className="min-h-screen"
      style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
      data-testid="page-terms"
    >
      <div className="max-w-3xl mx-auto px-4 py-12">
        <button
          onClick={() => setLocation("/pricing")}
          className="flex items-center gap-1.5 text-[11px] font-mono text-white/40 hover:text-white/65 transition-colors mb-8"
          data-testid="button-back-to-pricing"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Pricing
        </button>

        <h1
          className="text-3xl font-mono font-bold mb-2"
          style={{ color: "rgba(0,229,255,0.9)" }}
          data-testid="text-terms-title"
        >
          Terms of Agreement
        </h1>
        <p className="text-sm font-mono text-white/40 mb-10">
          Last updated: March 2026
        </p>

        <div className="space-y-8 text-sm font-mono text-white/65 leading-relaxed">
          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-overview">1. Service Overview</h2>
            <p>
              This agreement governs your use of the Resonance Protocol API service, including all
              subscription plans (Spark, Arc, and Resonance) and associated features. By subscribing
              to any plan, you agree to be bound by these terms.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-plans">2. Subscription Plans</h2>
            <p className="mb-3">
              We offer three subscription tiers, each with defined monthly credit allowances,
              protocol tier access, rate limits, and concurrency limits:
            </p>
            <ul className="list-disc list-inside space-y-1 text-white/55 ml-2">
              <li><span className="text-white/70 font-bold">Spark</span> — Entry-level access with Lite and Standard protocol tiers</li>
              <li><span className="text-white/70 font-bold">Arc</span> — Professional access including Lite, Standard, and Full protocol tiers</li>
              <li><span className="text-white/70 font-bold">Resonance</span> — Complete access to all tiers including Verification</li>
            </ul>
            <p className="mt-3">
              Plan parameters including credit amounts, rate limits, and pricing may be adjusted
              with reasonable notice to subscribers.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-credits">3. Credits & Usage</h2>
            <p className="mb-3">
              Each plan includes a monthly credit allowance. Credits are consumed based on the
              protocol tier used for each run:
            </p>
            <ul className="list-disc list-inside space-y-1 text-white/55 ml-2">
              <li>Lite tier — 1 credit per run</li>
              <li>Standard tier — 3 credits per run</li>
              <li>Full tier — 5 credits per run</li>
              <li>Verification tier — 8 credits per run</li>
            </ul>
            <p className="mt-3">
              Unused credits do not roll over to the next billing period. Credit allowances
              reset at the beginning of each billing cycle.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-overage">4. Overage Billing</h2>
            <p className="mb-3">
              When your monthly credit allowance is exhausted, additional runs will continue
              to be processed. Overage credits are automatically charged to your PayPal account
              at the per-credit rate associated with your plan:
            </p>
            <ul className="list-disc list-inside space-y-1 text-white/55 ml-2">
              <li>Spark plan — Standard overage rate</li>
              <li>Arc plan — Discounted overage rate</li>
              <li>Resonance plan — Best available overage rate</li>
            </ul>
            <p className="mt-3 text-amber-400/70">
              By subscribing to any plan, you authorize automatic overage charges via PayPal
              when your monthly credits are exhausted. You may set up usage alerts or contact
              support to disable overage billing.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-payment">5. Payment & Billing</h2>
            <p>
              All payments are processed through PayPal. Subscription fees are billed monthly
              in advance. Overage charges are billed at the end of each billing period or when
              a threshold is reached. You are responsible for maintaining a valid PayPal account
              and ensuring sufficient funds for both subscription and overage payments.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-usage-policy">6. Acceptable Use</h2>
            <p className="mb-3">You agree not to:</p>
            <ul className="list-disc list-inside space-y-1 text-white/55 ml-2">
              <li>Exceed your plan's rate limits through circumvention methods</li>
              <li>Share API keys or subscription access with unauthorized parties</li>
              <li>Use the service for any unlawful or abusive purpose</li>
              <li>Attempt to reverse-engineer or extract the underlying protocol logic</li>
              <li>Submit content designed to exploit, attack, or compromise the service</li>
              <li>Resell or redistribute the service output without authorization</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-suspension">7. Suspension & Termination</h2>
            <p>
              We reserve the right to suspend or terminate your subscription for violations
              of these terms, non-payment, or abuse of the service. In the event of
              suspension, any outstanding overage charges remain due. You may cancel your
              subscription at any time by contacting our support team; cancellation takes
              effect at the end of the current billing period.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-data">8. Data & Privacy</h2>
            <p>
              Input data submitted through the API is processed according to your selected
              protocol tier. We do not sell or share your input data with third parties.
              Aggregate, anonymized usage statistics may be used for service improvement.
              API access logs are retained for security and billing audit purposes.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-liability">9. Limitation of Liability</h2>
            <p>
              The service is provided "as is" without warranty of any kind. We are not liable
              for any indirect, incidental, or consequential damages arising from your use of
              the service. Our total liability is limited to the amount paid by you in the
              preceding 12-month period.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-changes">10. Changes to Terms</h2>
            <p>
              We may update these terms from time to time. Material changes will be
              communicated via the email address associated with your account at least 30 days
              before taking effect. Continued use of the service after changes constitutes
              acceptance of the updated terms.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-contact">11. Contact</h2>
            <p>
              For questions about these terms, your subscription, or overage billing,
              please contact our support team through the admin interface or via email.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-white/80 mb-3" data-testid="text-section-ip">12. Intellectual Property</h2>
            <p className="mb-3">
              The Urban Wolf Protocol: RESONANCE and all associated systems, architectures,
              methods, processes, and outputs are the exclusive intellectual property of
              their creator(s) and are protected under applicable intellectual property laws.
            </p>
            <p className="mb-3">
              This system is the subject of one or more pending patent applications,
              including Provisional Patent No. 63/804,085. All rights are reserved.
            </p>
            <p className="mb-3">
              You may not, without express written authorization:
            </p>
            <ul className="list-disc list-inside space-y-1 text-white/55 ml-2 mb-3">
              <li>Reproduce, copy, or clone any part of this system or its architecture</li>
              <li>Reverse engineer, decompile, or attempt to derive the underlying protocol logic</li>
              <li>Implement or recreate the methods, processes, or workflows described in or performed by this system</li>
              <li>Use the system's outputs to train, fine-tune, or develop competing systems</li>
              <li>Redistribute, sublicense, or commercially exploit any component of this system</li>
            </ul>
            <p className="text-amber-400/70 mb-4">
              Violation of these intellectual property protections may result in
              immediate termination of access, legal action, and claims for damages
              under applicable patent, copyright, and trade secret laws.
            </p>
            <div className="rounded-md px-4 py-3" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <p className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(0,229,255,0.55)" }} data-testid="text-patent-canonical">
                {PATENT_NOTICE_FULL}
              </p>
            </div>
          </section>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10">
          <div className="max-w-md mx-auto space-y-4">
            {alreadyAccepted ? (
              <div className="text-center space-y-3">
                <div className="flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-green-400" />
                  <span className="text-sm font-mono text-green-400/80">Terms already accepted</span>
                </div>
                <p className="text-[10px] font-mono text-white/30">
                  Accepted on {termsStatus?.acceptedAt ? new Date(termsStatus.acceptedAt).toLocaleDateString() : "a previous date"}
                </p>
                <Button
                  className="font-mono text-xs tracking-wide"
                  style={{
                    background: "rgba(0,229,255,0.15)",
                    border: "1px solid rgba(0,229,255,0.25)",
                    color: "rgba(0,229,255,0.85)",
                  }}
                  onClick={() => setLocation(selectedPlan ? `/pricing?plan=${selectedPlan}&termsAccepted=true` : "/pricing")}
                  data-testid="button-back-to-pricing-accepted"
                >
                  {selectedPlan ? "Continue to Subscribe" : "View Pricing Plans"}
                </Button>
              </div>
            ) : (
              <>
                <label className="flex items-start gap-3 cursor-pointer group" data-testid="label-accept-terms">
                  <input
                    type="checkbox"
                    checked={checkboxChecked}
                    onChange={(e) => setCheckboxChecked(e.target.checked)}
                    className="mt-1 accent-cyan-500 w-4 h-4 cursor-pointer"
                    data-testid="checkbox-accept-terms"
                  />
                  <span className="text-[11px] font-mono text-white/50 group-hover:text-white/65 transition-colors">
                    I have read, understood, and agree to be bound by these Terms of Agreement, including
                    the automatic overage billing provisions described in Section 4.
                  </span>
                </label>

                <Button
                  className="w-full font-mono text-xs tracking-wide"
                  style={{
                    background: checkboxChecked ? "rgba(0,229,255,0.15)" : "rgba(255,255,255,0.03)",
                    border: `1px solid ${checkboxChecked ? "rgba(0,229,255,0.25)" : "rgba(255,255,255,0.08)"}`,
                    color: checkboxChecked ? "rgba(0,229,255,0.85)" : "rgba(255,255,255,0.25)",
                  }}
                  disabled={!checkboxChecked || acceptTermsMutation.isPending}
                  onClick={handleAcceptTerms}
                  data-testid="button-accept-and-subscribe"
                >
                  {acceptTermsMutation.isPending ? (
                    <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Accepting terms...</span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      {selectedPlan ? "Accept Terms & Continue to Subscribe" : "Accept Terms of Agreement"}
                    </>
                  )}
                </Button>

                {!hasSession && (
                  <p className="text-[9px] font-mono text-white/25 text-center">
                    Sign in with an invite code to accept terms and subscribe.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
