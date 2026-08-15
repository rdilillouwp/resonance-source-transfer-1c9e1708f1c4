import { useState } from "react";
import { useLocation, Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import { PATENT_NOTICE_FULL } from "@shared/constants";
import {
  CERTIFIED_DEFINITION,
  ADVISORY_DEFINITION,
  WITHHELD_DEFINITION,
} from "@/lib/copy-constants";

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
      toast({ title: "Terms accepted", description: "You have accepted the Terms of Use." });
      queryClient.invalidateQueries({ queryKey: ["/api/public/terms-status"] });
      if (selectedPlan) {
        setLocation(`/pricing?plan=${selectedPlan}&termsAccepted=true`);
      }
    },
    onError: (err: any) => {
      toast({ title: "Error", description: "Failed to accept terms. Please try again.", variant: "destructive" });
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
          className="flex items-center gap-1.5 text-xs text-white/40 hover:text-muted-foreground transition-colors mb-8"
          data-testid="button-back-to-pricing"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Pricing
        </button>

        <h1
          className="text-3xl font-semibold mb-2"
          style={{ color: "rgba(45,212,216,0.9)" }}
          data-testid="text-terms-title"
        >
          Terms of Use
        </h1>
        <p className="text-sm text-white/40 mb-10">
          Last updated: June 2026
        </p>

        <div className="space-y-8 text-sm text-muted-foreground leading-relaxed">
          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-overview">1. Service Overview</h2>
            <p className="mb-3">
              These Terms of Use ("Terms") govern your access to and use of RESONANCE, a multi-phase analytical system. RESONANCE processes content through a series of structured analytical steps and labels the result based on how well the answer survives that review process.
            </p>
            <p>
              By accessing or using any part of the service, including all subscription plans (Spark, Arc, and Resonance) and associated features, you agree to be bound by these Terms. If you do not agree, do not use the service.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-plans">2. Subscription Plans</h2>
            <p className="mb-3">
              We offer three subscription tiers, each with defined monthly credit allowances,
              protocol tier access, rate limits, and concurrency limits:
            </p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground ml-2">
              <li><span className="text-foreground/70 font-bold">Spark</span>: Entry-level access with Lite and Standard protocol tiers</li>
              <li><span className="text-foreground/70 font-bold">Arc</span>: Professional access including Lite, Standard, and Full protocol tiers</li>
              <li><span className="text-foreground/70 font-bold">Resonance</span>: Complete access to all tiers including Verification</li>
            </ul>
            <p className="mt-3">
              Plan parameters including credit amounts, rate limits, and pricing may be adjusted
              with reasonable notice to subscribers.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-credits">3. Credits & Usage</h2>
            <p className="mb-3">
              Each plan includes a monthly credit allowance. Credits are consumed based on the
              protocol tier used for each run:
            </p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground ml-2">
              <li>Lite tier: 1 credit per run</li>
              <li>Standard tier: 3 credits per run</li>
              <li>Full tier: 5 credits per run</li>
              <li>Verification tier: 8 credits per run</li>
            </ul>
            <p className="mt-3">
              Unused credits do not roll over to the next billing period. Credit allowances
              reset at the beginning of each billing cycle.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-overage">4. Overage Billing</h2>
            <p className="mb-3">
              When your monthly credit allowance is exhausted, additional runs will continue
              to be processed. Overage credits are automatically charged to your PayPal account
              at the per-credit rate associated with your plan:
            </p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground ml-2">
              <li>Spark plan: Standard overage rate</li>
              <li>Arc plan: Discounted overage rate</li>
              <li>Resonance plan: Best available overage rate</li>
            </ul>
            <p className="mt-3 text-amber-400/70">
              By subscribing to any plan, you authorize automatic overage charges via PayPal
              when your monthly credits are exhausted. You may set up usage alerts or contact
              support to disable overage billing.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-payment">5. Payment & Billing</h2>
            <p>
              All payments are processed through PayPal. Subscription fees are billed monthly
              in advance. Overage charges are billed at the end of each billing period or when
              a threshold is reached. You are responsible for maintaining a valid PayPal account
              and ensuring sufficient funds for both subscription and overage payments.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-usage-policy">6. Acceptable Use</h2>
            <p className="mb-3">You agree not to:</p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground ml-2">
              <li>Exceed your plan's rate limits through circumvention methods</li>
              <li>Share API keys or subscription access with unauthorized parties</li>
              <li>Use the service for any unlawful or abusive purpose</li>
              <li>Attempt to reverse-engineer or extract the underlying analytical methods</li>
              <li>Submit content designed to exploit, attack, or compromise the service</li>
              <li>Resell or redistribute the service output without authorization</li>
              <li>Use the system's outputs to train, fine-tune, or develop competing AI systems</li>
              <li>Submit content at scale or in an automated manner without prior authorization</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-suspension">7. Suspension & Termination</h2>
            <p>
              We reserve the right to suspend or terminate your subscription for violations
              of these Terms, non-payment, or abuse of the service. In the event of
              suspension, any outstanding overage charges remain due. You may cancel your
              subscription at any time by contacting our support team; cancellation takes
              effect at the end of the current billing period.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-data">8. Data & Privacy</h2>
            <p className="mb-3">
              Your privacy matters to us. The following summarizes how we handle your data. For full details, please review our <Link href="/privacy" className="underline" style={{ color: "rgba(45,212,216,0.85)" }} data-testid="link-privacy-inline">Privacy Policy</Link>.
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>Input data submitted through the service is processed according to your selected protocol tier and stored securely for the purpose of delivering your results.</li>
              <li>We do not sell your data or share it with third parties, except as required for service operation (e.g., AI model providers for processing), security, or legal compliance.</li>
              <li>Interaction patterns, performance data, and aggregated, anonymized usage signals may be used to improve system functionality, routing, weighting, and behavior.</li>
              <li>Your specific inputs and individual results remain private to you.</li>
              <li>Access logs are retained for security and billing audit purposes.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-ai-disclosure">9. AI-Generated Outputs & Disclosures</h2>
            <p className="mb-3">
              All outputs produced by RESONANCE are AI-generated. By using this service, you acknowledge and agree that:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>Outputs may be inaccurate, incomplete, or require further interpretation. While the system employs multiple analytical steps, no AI system guarantees perfect accuracy.</li>
              <li>The system processes content through structured analytical steps and may produce outputs that are direct or analytically intense in nature.</li>
              <li>RESONANCE does not replace professional legal, medical, financial, therapeutic, or any other form of licensed advice. Consult qualified professionals for decisions in these areas.</li>
              <li>You are solely responsible for how you interpret and act on the outputs provided.</li>
              <li>AI-generated outputs carry no guarantee of uniqueness. Similar inputs may produce similar outputs for different users.</li>
            </ul>
            <p className="mt-3">
              For more details, see our <Link href="/ai-disclosure" className="underline" style={{ color: "rgba(45,212,216,0.85)" }} data-testid="link-ai-disclosure-inline">AI & Data Disclosure</Link>.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-certification-accuracy">10. Certification, Advisory Status, and Accuracy</h2>
            <p className="mb-3">
              RESONANCE labels outputs with outcome states based on how well an answer survives the system's internal review process. These labels are process descriptions, not factual guarantees or professional certifications.
            </p>
            <ul className="list-disc list-inside space-y-2 text-muted-foreground ml-2 mb-4">
              <li>
                <span className="text-foreground/70 font-bold">Certified</span> — {CERTIFIED_DEFINITION}
              </li>
              <li>
                <span className="text-foreground/70 font-bold">Advisory</span> — {ADVISORY_DEFINITION}
              </li>
              <li>
                <span className="text-foreground/70 font-bold">Withheld</span> — {WITHHELD_DEFINITION}
              </li>
            </ul>
            <p className="mb-3">
              Specifically, you acknowledge and agree that:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>A "Certified" outcome label means the system's internal process checks passed. It does not mean that every fact in the output is correct, complete, or professionally verified.</li>
              <li>Outcome labels are not professional certifications of any kind and do not carry the legal, regulatory, or ethical weight of certifications issued by licensed professionals.</li>
              <li>Outcome labels do not replace your obligation to independently verify facts and exercise your own judgment before acting.</li>
              <li>For personal, legal, medical, financial, career, and relationship questions, RESONANCE outputs are informational and reflection support only. They are not a substitute for professional counsel.</li>
              <li>You are solely responsible for any decision or action taken based on RESONANCE outputs, regardless of the outcome label assigned.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-ip">11. Intellectual Property & Output Ownership</h2>
            <p className="mb-3">
              RESONANCE and all associated systems, architectures,
              methods, processes, and outputs are the exclusive intellectual property of
              their creator(s) and are protected under applicable intellectual property laws.
            </p>
            <p className="mb-3">
              This system is the subject of one or more pending patent applications,
              including U.S. Patent Application No. 19/675,458 (nonprovisional utility patent,
              filed May 12, 2026). All rights are reserved.
            </p>
            <p className="mb-3 text-foreground/70 font-bold">Output Ownership:</p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground ml-2 mb-3">
              <li>You retain ownership of all content you submit as input.</li>
              <li>You may use the AI-generated outputs for your own purposes, subject to these Terms.</li>
              <li>The platform retains all rights to operate, process, and improve the system, including rights to the protocol, methods, and system architecture.</li>
              <li>AI-generated outputs carry no guarantee of uniqueness and may not be claimed as solely your own intellectual property.</li>
            </ul>
            <p className="mb-3 text-foreground/70 font-bold">Restrictions:</p>
            <p className="mb-3">
              You may not, without express written authorization:
            </p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground ml-2 mb-3">
              <li>Reproduce, copy, or clone any part of this system or its architecture</li>
              <li>Reverse engineer, decompile, or attempt to derive the underlying analytical methods</li>
              <li>Implement or recreate the methods, processes, or workflows described in or performed by this system</li>
              <li>Use the system's outputs to train, fine-tune, or develop competing systems</li>
              <li>Redistribute, sublicense, or commercially exploit any component of this system</li>
            </ul>
            <p className="text-amber-400/70 mb-4">
              Violation of these intellectual property protections may result in
              immediate termination of access, legal action, and claims for damages
              under applicable patent, copyright, and trade secret laws.
            </p>
            <div className="rounded-md px-4 py-3" style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.15)" }}>
              <p className="text-xs leading-relaxed" style={{ color: "rgba(45,212,216,0.55)" }} data-testid="text-patent-canonical">
                {PATENT_NOTICE_FULL}
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-liability">12. Limitation of Liability & Warranty Disclaimer</h2>
            <p className="mb-3">
              THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND, WHETHER EXPRESS, IMPLIED, STATUTORY, OR OTHERWISE. WE DISCLAIM ALL WARRANTIES INCLUDING, WITHOUT LIMITATION, IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.
            </p>
            <p className="mb-3">
              We do not warrant that the service will be uninterrupted, error-free, or that outputs will be accurate, complete, or suitable for any particular purpose. You use the service at your own risk.
            </p>
            <p>
              IN NO EVENT SHALL WE BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES ARISING FROM YOUR USE OF THE SERVICE. OUR TOTAL AGGREGATE LIABILITY IS LIMITED TO THE AMOUNT PAID BY YOU IN THE TWELVE (12) MONTHS PRECEDING THE EVENT GIVING RISE TO THE CLAIM.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-changes">13. Changes to Terms</h2>
            <p>
              We may update these Terms from time to time. Material changes will be
              communicated via the email address associated with your account at least 30 days
              before taking effect. Continued use of the service after changes constitutes
              acceptance of the updated Terms.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-governing-law">14. Governing Law & Dispute Resolution</h2>
            <p className="mb-3">
              These Terms are governed by and construed in accordance with applicable law. Any disputes arising from or related to these Terms or your use of the service shall be resolved through good-faith negotiation. If negotiation fails, disputes shall be submitted to binding arbitration in accordance with standard commercial arbitration rules.
            </p>
            <p>
              You agree to resolve disputes individually and waive any right to participate in class-action lawsuits or class-wide arbitration.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-contact">15. Contact & Legal Notices</h2>
            <p>
              For questions about these Terms, your subscription, billing, privacy, or any legal matter, please contact our support team through the admin interface or via email. Legal notices should be sent to the contact information provided within the platform.
            </p>
          </section>
        </div>

        <div className="mt-12 pt-8 border-t border-white/10">
          <div className="max-w-md mx-auto space-y-4">
            {alreadyAccepted ? (
              <div className="text-center space-y-3">
                <div className="flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-green-400" />
                  <span className="text-sm text-green-400/80">Terms already accepted</span>
                </div>
                <p className="text-xs text-white/30">
                  Accepted on {termsStatus?.acceptedAt ? new Date(termsStatus.acceptedAt).toLocaleDateString() : "a previous date"}
                </p>
                <Button
                  className="font-mono text-xs tracking-wide"
                  style={{
                    background: "rgba(45,212,216,0.15)",
                    border: "1px solid rgba(45,212,216,0.25)",
                    color: "rgba(45,212,216,0.85)",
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
                  <span className="text-xs text-muted-foreground group-hover:text-muted-foreground transition-colors">
                    I have read, understood, and agree to be bound by these Terms of Use, including
                    the automatic overage billing provisions described in Section 4, the <Link href="/privacy" className="underline" style={{ color: "rgba(45,212,216,0.65)" }}>Privacy Policy</Link>, and the <Link href="/ai-disclosure" className="underline" style={{ color: "rgba(45,212,216,0.65)" }}>AI & Data Disclosure</Link>.
                  </span>
                </label>

                <Button
                  className="w-full text-xs tracking-wide"
                  style={{
                    background: checkboxChecked ? "rgba(45,212,216,0.15)" : "rgba(255,255,255,0.03)",
                    border: `1px solid ${checkboxChecked ? "rgba(45,212,216,0.25)" : "rgba(255,255,255,0.08)"}`,
                    color: checkboxChecked ? "rgba(45,212,216,0.85)" : "rgba(255,255,255,0.25)",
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
                      {selectedPlan ? "Accept Terms & Continue to Subscribe" : "Accept Terms of Use"}
                    </>
                  )}
                </Button>

                {!hasSession && (
                  <p className="text-xs text-white/25 text-center">
                    Sign in with an invite code to accept terms and subscribe.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        <LegalFooterLinks />
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
