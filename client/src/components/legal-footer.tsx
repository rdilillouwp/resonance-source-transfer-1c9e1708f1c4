import { Link } from "wouter";

export function LegalFooterLinks() {
  return (
    <div className="flex items-center justify-center gap-3 mt-6 mb-2" data-testid="legal-footer-links">
      <Link
        href="/terms"
        className="text-[10px] font-mono hover:underline transition-colors"
        style={{ color: "rgba(0,229,255,0.35)" }}
        data-testid="link-footer-terms"
      >
        Terms of Use
      </Link>
      <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.15)" }}>·</span>
      <Link
        href="/privacy"
        className="text-[10px] font-mono hover:underline transition-colors"
        style={{ color: "rgba(0,229,255,0.35)" }}
        data-testid="link-footer-privacy"
      >
        Privacy Policy
      </Link>
      <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.15)" }}>·</span>
      <Link
        href="/ai-disclosure"
        className="text-[10px] font-mono hover:underline transition-colors"
        style={{ color: "rgba(0,229,255,0.35)" }}
        data-testid="link-footer-ai-disclosure"
      >
        AI & Data Disclosure
      </Link>
      <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.15)" }}>·</span>
      <Link
        href="/pricing"
        className="text-[10px] font-mono hover:underline transition-colors"
        style={{ color: "rgba(0,229,255,0.35)" }}
        data-testid="link-footer-pricing"
      >
        Pricing
      </Link>
      <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.15)" }}>·</span>
      <Link
        href="/verify"
        className="text-[10px] font-mono hover:underline transition-colors"
        style={{ color: "rgba(0,229,255,0.35)" }}
        data-testid="link-footer-verify"
      >
        Verify
      </Link>
      <span className="text-[10px]" style={{ color: "rgba(0,229,255,0.15)" }}>·</span>
      <Link
        href="/faq"
        className="text-[10px] font-mono hover:underline transition-colors"
        style={{ color: "rgba(0,229,255,0.35)" }}
        data-testid="link-footer-faq"
      >
        FAQ
      </Link>
    </div>
  );
}
