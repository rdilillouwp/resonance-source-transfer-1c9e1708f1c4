import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useState, CSSProperties, useRef, useCallback, useEffect } from "react";
import { Link } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Loader2, Copy, Check, Trash2, Plus, Key, Shield, X, Mail, TicketCheck, Users, Zap, MessageSquare, Download, Image, Pencil, ChevronDown, ChevronRight, ExternalLink, Share2, FileText, Lock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import { useMemo } from "react";

interface InviteCode {
  id: number;
  code: string;
  label: string | null;
  maxUses: number;
  useCount: number;
  createdAt: string;
  expiresAt: string | null;
  isExpired?: boolean;
  isFullyUsed?: boolean;
  runMode?: string | null;
  creditGrant?: number;
  ndaRequired?: boolean;
  ndaVersionId?: number | null;
  ndaAccessTier?: string | null;
  ndaBlockBeforeAccess?: boolean;
}

interface NdaVersion {
  id: number;
  agreementId: number;
  versionNumber: number;
  effectiveDate: string;
  isRevoked: boolean;
  agreementName?: string;
}

const NDA_ACCESS_TIER_LABELS: Record<string, string> = {
  public: "Public",
  nda_demo: "NDA Demo",
  pilot: "Pilot Customer",
  strategic: "Strategic Partner",
  acquisition_dd: "Acquisition DD",
};

interface InviteSession {
  id: number;
  status: string;
  provider: string;
  routeProfile: string | null;
  subject: string | null;
  createdAt: string;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast({ title: "Copied", description: "Invite code copied to clipboard." });
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not available */
    }
  };
  return (
    <button
      data-testid={`button-copy-${text}`}
      onClick={handleCopy}
      className="ml-1.5 p-1 rounded text-muted-foreground hover:text-foreground/75 transition-colors"
      aria-label={`Copy code ${text}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

function InviteShareGraphic({
  code,
  label,
  maxUses,
  expiresAt,
  onDismiss,
}: {
  code: string;
  label: string | null;
  maxUses: number;
  expiresAt: string | null;
  onDismiss: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [generating, setGenerating] = useState(false);

  const drawCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const W = 1080;
    const H = 1420;
    canvas.width = W;
    canvas.height = H;
    const cx = W / 2;

    const bgGrad = ctx.createRadialGradient(cx, 400, 0, cx, H / 2, H);
    bgGrad.addColorStop(0, "#0d1520");
    bgGrad.addColorStop(0.4, "#080e16");
    bgGrad.addColorStop(1, "#04060a");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(45,212,216,0.04)";
    ctx.lineWidth = 1;
    for (let i = 0; i < W; i += 36) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, H); ctx.stroke();
    }
    for (let i = 0; i < H; i += 36) {
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(W, i); ctx.stroke();
    }

    const topBarY = 0;
    const topBarGrad = ctx.createLinearGradient(0, topBarY, 0, topBarY + 4);
    topBarGrad.addColorStop(0, "rgba(45,212,216,0.6)");
    topBarGrad.addColorStop(1, "rgba(45,212,216,0)");
    ctx.fillStyle = topBarGrad;
    ctx.fillRect(0, topBarY, W, 4);

    ctx.font = "bold 16px 'Courier New', monospace";
    ctx.fillStyle = "rgba(45,212,216,0.85)";
    ctx.textAlign = "center";
    ctx.fillText("R E S O N A N C E", cx, 55);

    ctx.font = "bold 13px 'Courier New', monospace";
    ctx.fillStyle = "rgba(45,212,216,0.4)";
    ctx.fillText("- PRIVATE INTELLIGENCE PLATFORM -", cx, 80);

    const ringY = 400;
    const ringR = 250;

    const outerGlow = ctx.createRadialGradient(cx, ringY, ringR - 40, cx, ringY, ringR + 80);
    outerGlow.addColorStop(0, "rgba(45,212,216,0)");
    outerGlow.addColorStop(0.5, "rgba(45,212,216,0.06)");
    outerGlow.addColorStop(0.8, "rgba(45,212,216,0.03)");
    outerGlow.addColorStop(1, "rgba(45,212,216,0)");
    ctx.fillStyle = outerGlow;
    ctx.fillRect(cx - ringR - 100, ringY - ringR - 100, (ringR + 100) * 2, (ringR + 100) * 2);

    ctx.strokeStyle = "rgba(45,212,216,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, ringY, ringR + 45, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = "rgba(45,212,216,0.12)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, ringY, ringR + 20, 0, Math.PI * 2); ctx.stroke();

    ctx.save();
    ctx.shadowColor = "rgba(45,212,216,0.5)";
    ctx.shadowBlur = 20;
    ctx.strokeStyle = "rgba(45,212,216,0.55)";
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(cx, ringY, ringR, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = "rgba(45,212,216,0.15)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, ringY, ringR - 20, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = "rgba(45,212,216,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, ringY, ringR - 40, 0, Math.PI * 2); ctx.stroke();

    const segments = 21;
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(angle) * (ringR - 15);
      const y1 = ringY + Math.sin(angle) * (ringR - 15);
      const x2 = cx + Math.cos(angle) * (ringR + 15);
      const y2 = ringY + Math.sin(angle) * (ringR + 15);
      const alpha = 0.2 + (i / segments) * 0.45;
      ctx.save();
      ctx.shadowColor = `rgba(45,212,216,${alpha * 0.5})`;
      ctx.shadowBlur = 6;
      ctx.strokeStyle = `rgba(45,212,216,${alpha})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.restore();
    }

    const coreGlow = ctx.createRadialGradient(cx, ringY, 0, cx, ringY, 140);
    coreGlow.addColorStop(0, "rgba(45,212,216,0.12)");
    coreGlow.addColorStop(0.5, "rgba(45,212,216,0.04)");
    coreGlow.addColorStop(1, "rgba(45,212,216,0)");
    ctx.fillStyle = coreGlow;
    ctx.fillRect(cx - 140, ringY - 140, 280, 280);

    ctx.save();
    ctx.shadowColor = "rgba(45,212,216,0.4)";
    ctx.shadowBlur = 25;
    ctx.font = "bold 80px 'Orbitron', sans-serif";
    ctx.fillStyle = "rgba(45,212,216,0.92)";
    ctx.textAlign = "center";
    ctx.fillText("UW", cx, ringY + 28);
    ctx.restore();

    ctx.font = "15px 'Courier New', monospace";
    ctx.fillStyle = "rgba(45,212,216,0.35)";
    ctx.fillText("21-PHASE ENGINE", cx, ringY + 58);

    const titleY = ringY + ringR + 55;
    ctx.save();
    ctx.shadowColor = "rgba(45,212,216,0.3)";
    ctx.shadowBlur = 10;
    ctx.font = "bold 28px 'Orbitron', sans-serif";
    ctx.fillStyle = "rgba(45,212,216,0.95)";
    ctx.fillText("RESONANCE", cx, titleY);
    ctx.restore();

    ctx.font = "bold 14px 'Courier New', monospace";
    ctx.fillStyle = "rgba(255,255,255,0.3)";
    ctx.fillText("AI  INTELLIGENCE  ENGINE", cx, titleY + 28);

    const featY = titleY + 75;
    const features = [
      "21-PHASE AI ANALYSIS",
      "VERIFIED OUTPUT",
      "MULTI-MODEL COMPARISON",
      "BEHAVIORAL INTELLIGENCE",
    ];

    const featDivGrad1 = ctx.createLinearGradient(cx - 320, 0, cx + 320, 0);
    featDivGrad1.addColorStop(0, "rgba(45,212,216,0)");
    featDivGrad1.addColorStop(0.5, "rgba(45,212,216,0.35)");
    featDivGrad1.addColorStop(1, "rgba(45,212,216,0)");
    ctx.strokeStyle = featDivGrad1;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - 320, featY - 20); ctx.lineTo(cx + 320, featY - 20); ctx.stroke();

    const featBoxW = 700;
    const featBoxH = features.length * 42 + 24;
    const featBoxX = cx - featBoxW / 2;
    const featBoxY = featY - 12;
    const featBoxGrad = ctx.createLinearGradient(featBoxX, featBoxY, featBoxX + featBoxW, featBoxY + featBoxH);
    featBoxGrad.addColorStop(0, "rgba(45,212,216,0.04)");
    featBoxGrad.addColorStop(1, "rgba(45,212,216,0.01)");
    ctx.fillStyle = featBoxGrad;
    roundRect(ctx, featBoxX, featBoxY, featBoxW, featBoxH, 10);
    ctx.fill();
    ctx.strokeStyle = "rgba(45,212,216,0.12)";
    ctx.lineWidth = 1;
    roundRect(ctx, featBoxX, featBoxY, featBoxW, featBoxH, 10);
    ctx.stroke();

    features.forEach((feat, i) => {
      const fy = featY + 18 + i * 42;
      ctx.font = "bold 20px 'Courier New', monospace";
      ctx.fillStyle = "rgba(45,212,216,0.82)";
      ctx.textAlign = "center";
      const dotColor = "rgba(45,212,216,0.6)";
      ctx.fillStyle = dotColor;
      ctx.beginPath(); ctx.arc(cx - 260, fy - 5, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(45,212,216,0.82)";
      ctx.textAlign = "left";
      ctx.fillText(feat, cx - 240, fy);
    });

    const featDivGrad2 = ctx.createLinearGradient(cx - 320, 0, cx + 320, 0);
    featDivGrad2.addColorStop(0, "rgba(45,212,216,0)");
    featDivGrad2.addColorStop(0.5, "rgba(45,212,216,0.35)");
    featDivGrad2.addColorStop(1, "rgba(45,212,216,0)");
    ctx.strokeStyle = featDivGrad2;
    ctx.beginPath(); ctx.moveTo(cx - 320, featBoxY + featBoxH + 15); ctx.lineTo(cx + 320, featBoxY + featBoxH + 15); ctx.stroke();

    const inviteY = featBoxY + featBoxH + 55;
    ctx.font = "bold 18px 'Courier New', monospace";
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.textAlign = "center";
    ctx.fillText("Y O U ' V E   B E E N   I N V I T E D", cx, inviteY);

    const codeY = inviteY + 70;
    ctx.save();
    const codePadX = 60;
    const codeBoxW = Math.max(code.length * 42 + codePadX * 2, 480);
    const codeBoxH = 110;
    const codeBoxX = cx - codeBoxW / 2;
    const codeBoxY = codeY - 65;

    const codeBoxGrad = ctx.createLinearGradient(codeBoxX, codeBoxY, codeBoxX + codeBoxW, codeBoxY + codeBoxH);
    codeBoxGrad.addColorStop(0, "rgba(45,212,216,0.10)");
    codeBoxGrad.addColorStop(1, "rgba(45,212,216,0.04)");
    ctx.fillStyle = codeBoxGrad;
    roundRect(ctx, codeBoxX, codeBoxY, codeBoxW, codeBoxH, 14);
    ctx.fill();

    ctx.save();
    ctx.shadowColor = "rgba(45,212,216,0.3)";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = "rgba(45,212,216,0.50)";
    ctx.lineWidth = 2;
    roundRect(ctx, codeBoxX, codeBoxY, codeBoxW, codeBoxH, 14);
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    ctx.save();
    ctx.shadowColor = "rgba(45,212,216,0.35)";
    ctx.shadowBlur = 15;
    ctx.font = "bold 56px 'Orbitron', 'Courier New', monospace";
    ctx.fillStyle = "rgba(45,212,216,0.97)";
    ctx.textAlign = "center";
    ctx.fillText(code, cx, codeY);
    ctx.restore();

    ctx.font = "14px 'Courier New', monospace";
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.textAlign = "center";
    ctx.fillText("A C C E S S   C O D E", cx, codeY + 38);

    const usesText = maxUses === 1 ? "SINGLE USE" : `${maxUses} USES`;
    const usesY = codeY + 78;
    ctx.font = "bold 22px 'Orbitron', sans-serif";
    const measuredW = Math.max(ctx.measureText(usesText).width + 60, 180);
    const usesBadgeH = 42;
    const usesBadgeX = cx - measuredW / 2;
    const usesBadgeY = usesY - 28;

    const usesBadgeGrad = ctx.createLinearGradient(usesBadgeX, usesBadgeY, usesBadgeX + measuredW, usesBadgeY + usesBadgeH);
    usesBadgeGrad.addColorStop(0, "rgba(45,212,216,0.15)");
    usesBadgeGrad.addColorStop(1, "rgba(45,212,216,0.06)");
    ctx.fillStyle = usesBadgeGrad;
    roundRect(ctx, usesBadgeX, usesBadgeY, measuredW, usesBadgeH, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(45,212,216,0.45)";
    ctx.lineWidth = 1.5;
    roundRect(ctx, usesBadgeX, usesBadgeY, measuredW, usesBadgeH, 8);
    ctx.stroke();

    ctx.font = "bold 22px 'Orbitron', sans-serif";
    ctx.fillStyle = "rgba(45,212,216,0.95)";
    ctx.textAlign = "center";
    ctx.fillText(usesText, cx, usesY);

    if (label) {
      ctx.font = "16px 'Courier New', monospace";
      ctx.fillStyle = "rgba(45,212,216,0.85)";
      ctx.fillText(label.toUpperCase(), cx, usesY + 40);
    }

    const validY = label ? usesY + 70 : usesY + 50;
    ctx.font = "15px 'Courier New', monospace";
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    if (expiresAt) {
      const expDate = new Date(expiresAt);
      ctx.fillText(`VALID UNTIL ${expDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).toUpperCase()}`, cx, validY);
    } else {
      ctx.fillText("NO EXPIRATION", cx, validY);
    }

    const appUrl = typeof window !== "undefined" ? window.location.origin : "";
    const urlY = H - 110;
    const urlBoxW = 560;
    const urlBoxH = 52;
    const urlBoxGrad = ctx.createLinearGradient(cx - urlBoxW / 2, 0, cx + urlBoxW / 2, 0);
    urlBoxGrad.addColorStop(0, "rgba(45,212,216,0.05)");
    urlBoxGrad.addColorStop(0.5, "rgba(45,212,216,0.12)");
    urlBoxGrad.addColorStop(1, "rgba(45,212,216,0.05)");
    ctx.fillStyle = urlBoxGrad;
    roundRect(ctx, cx - urlBoxW / 2, urlY - 34, urlBoxW, urlBoxH, 10);
    ctx.fill();
    ctx.strokeStyle = "rgba(45,212,216,0.20)";
    ctx.lineWidth = 1;
    roundRect(ctx, cx - urlBoxW / 2, urlY - 34, urlBoxW, urlBoxH, 10);
    ctx.stroke();

    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillStyle = "rgba(45,212,216,0.80)";
    ctx.fillText(appUrl.replace(/^https?:\/\//, ""), cx, urlY);

    const footY = H - 35;
    const footGrad = ctx.createLinearGradient(cx - 350, 0, cx + 350, 0);
    footGrad.addColorStop(0, "rgba(45,212,216,0)");
    footGrad.addColorStop(0.5, "rgba(45,212,216,0.20)");
    footGrad.addColorStop(1, "rgba(45,212,216,0)");
    ctx.strokeStyle = footGrad;
    ctx.beginPath(); ctx.moveTo(cx - 350, footY - 20); ctx.lineTo(cx + 350, footY - 20); ctx.stroke();

    ctx.font = "13px 'Courier New', monospace";
    ctx.fillStyle = "rgba(255,255,255,0.20)";
    ctx.fillText("PRIVATE ACCESS  ·  DO NOT SHARE PUBLICLY", cx, footY);
  }, [code, label, maxUses, expiresAt]);

  const handleGenerate = useCallback(() => {
    setGenerating(true);
    requestAnimationFrame(() => {
      drawCard();
      setGenerating(false);
    });
  }, [drawCard]);

  const downloadPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `resonance-invite-${code}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }, [code]);

  const handleDownload = downloadPng;

  const handleShare = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) { downloadPng(); return; }
      const file = new File([blob], `resonance-invite-${code}.png`, { type: "image/png" });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "RESONANCE Invite", text: `You've been invited to RESONANCE. Your invite code: ${code}. Visit ${window.location.origin} to get started. ${maxUses === 1 ? "Your code is single-use." : `Your code allows ${maxUses} uses.`}` });
      } else {
        downloadPng();
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== "AbortError") {
        downloadPng();
      }
    }
  }, [code, maxUses, downloadPng]);

  return (
    <div className="mt-4 rounded-xl overflow-hidden"
      style={{ background: "rgba(45,212,216,0.03)", border: "1px solid rgba(45,212,216,0.15)" }}>
      <div className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: "1px solid rgba(45,212,216,0.10)" }}>
        <div className="flex items-center gap-2">
          <Image className="w-4 h-4" style={{ color: "rgba(45,212,216,0.92)" }} />
          <span className="font-mono text-xs tracking-[0.14em] uppercase" style={{ color: "rgba(45,212,216,0.90)" }}>
            SHARE GRAPHIC
          </span>
          <span className="font-mono text-xs text-muted-foreground">{code}</span>
        </div>
        <button onClick={onDismiss} className="p-1 rounded hover:bg-card text-muted-foreground hover:text-muted-foreground transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-4 flex flex-col items-center gap-4">
        <canvas ref={canvasRef} className="rounded-lg max-w-full" style={{ maxHeight: 500, width: "auto", display: canvasRef.current?.width ? "block" : "none" }} />
        <div className="flex gap-3">
          <Button size="sm" variant="outline" onClick={handleGenerate} disabled={generating}
            className="font-mono text-xs border text-muted-foreground hover:text-foreground/80 hover:border-amber-500/30"
            data-testid="button-generate-graphic">
            {generating ? <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" /> : <Image className="w-3.5 h-3.5 mr-2" />}
            {canvasRef.current?.width ? "Regenerate" : "Generate Preview"}
          </Button>
          {canvasRef.current?.width && (
            <>
              <Button size="sm" onClick={handleDownload}
                className="font-mono text-xs"
                data-testid="button-download-graphic">
                <Download className="w-3.5 h-3.5 mr-2" />Download PNG
              </Button>
              <Button size="sm" variant="outline" onClick={handleShare}
                className="font-mono text-xs border text-muted-foreground hover:text-foreground/80 hover:border-green-500/30"
                data-testid="button-share-graphic">
                <Share2 className="w-3.5 h-3.5 mr-2" />Share
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function InviteEmailTemplate({
  code,
  recipient,
  maxUses,
  expiresAt,
  onDismiss,
}: {
  code: string;
  recipient: string;
  maxUses: number;
  expiresAt: string | null;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const appUrl = typeof window !== "undefined" ? window.location.origin : "";
  const greeting = recipient.trim() ? `Hello ${recipient.trim()},` : "Hello,";

  const plainText = `RESONANCE - PRIVATE ACCESS INVITATION
══════════════════════════════════════════════════════

${greeting}

You have been granted private access to RESONANCE, an AI content analysis engine with a 21-stage review process.

YOUR ACCESS CODE
────────────────
${code}

This code expires after 5 days from creation.

HOW TO ACCESS
────────────────────
1. Visit: ${appUrl}
2. Accept the terms when prompted
3. Enter the access code above to unlock the runtime
4. Submit your content and start your analysis

${maxUses === 1 ? "Your code is single-use." : `Your code allows ${maxUses} uses.`} Once you run your analysis, your session is preserved in view-only mode. Do not share this code.

──────────────────────────────────────────────────────
DISCLAIMER: This is a private beta access invitation. Results generated by RESONANCE are for informational and analysis purposes only. This session and its outputs may be retained for audit and compliance review. Access is non-transferable.

RESONANCE - Confidential
${appUrl}`;

  const smsBody = `You've been invited to RESONANCE.\n\nYour access code: ${code}\nValid for 5 days from creation.\n\nVisit ${appUrl}. Accept terms, enter your code, and start your analysis.\n\n${maxUses === 1 ? "Single-use." : `Allows ${maxUses} uses.`} Do not share.`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard not available */
    }
  };

  const handleTextInvite = () => {
    window.open(`sms:?&body=${encodeURIComponent(smsBody)}`, "_self");
  };

  const cyan = "rgba(45,212,216,";
  const panel: CSSProperties = {
    background: "#080c12",
    border: `1px solid ${cyan}0.22)`,
    borderRadius: "14px",
    
    overflow: "hidden",
    maxWidth: "520px",
    width: "100%",
  };

  return (
    <div className="mt-5" data-testid="panel-invite-template">
      <div style={panel}>
        <div className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: `1px solid ${cyan}0.12)`, background: `linear-gradient(90deg, rgba(12,18,28,0.8) 0%, rgba(8,12,18,0.8) 100%)` }}>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: `${cyan}0.10)`, border: `1px solid ${cyan}0.28)` }}>
              <Shield className="w-4 h-4" style={{ color: "rgba(45,212,216,1)" }} />
            </div>
            <div>
              <div className="text-xs tracking-[0.18em] font-bold" style={{ color: "rgba(45,212,216,1)" }}>
                RESONANCE
              </div>
              <div className="text-xs font-mono tracking-[0.22em] uppercase mt-0.5" style={{ color: `${cyan}0.35)` }}>
                Private Access Invitation
              </div>
            </div>
          </div>
          <button onClick={onDismiss} className="p-1.5 rounded text-muted-foreground hover:text-muted-foreground transition-colors" data-testid="button-dismiss-template" aria-label="Dismiss invite template">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div style={{ height: "1px", background: "linear-gradient(90deg, transparent, rgba(45,212,216,0.88), transparent)" }} />

        <div className="px-5 py-5 space-y-5">
          <div>
            <div className="text-[12px] font-mono mb-1.5" style={{ color: "rgba(229,233,240,0.92)" }}>{greeting}</div>
            <div className="text-xs leading-relaxed" style={{ color: "rgba(229,233,240,0.72)" }}>
              You have been granted private access to{" "}
              <span className="font-semibold" style={{ color: `${cyan}0.70)` }}>RESONANCE</span>
              {" "}- an AI content analysis engine with a 21-stage review process. Your session has been reserved.
            </div>
          </div>

          <div>
            <div className="text-xs font-mono uppercase tracking-[0.20em] mb-2" style={{ color: `${cyan}0.40)` }}>
              Your Access Code
            </div>
            <div className="flex items-center justify-between px-4 py-3.5 rounded-lg"
              style={{ background: "rgba(45,212,216,0.05)", border: `1px solid ${cyan}0.28)` }}>
              <span className="font-mono text-lg font-bold tracking-[0.25em]" style={{ color: "rgba(45,212,216,1)" }} data-testid="text-template-code">{code}</span>
              <CopyButton text={code} />
            </div>
          </div>

          <div className="text-[11px] font-mono text-center py-1" style={{ color: "rgba(229,233,240,0.50)" }}>
            This code expires after 5 days from creation.
          </div>

          <div className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: `${cyan}0.45)` }} />
            <span className="text-xs font-mono" style={{ color: `${cyan}0.55)` }}>{appUrl}</span>
          </div>

          <div>
            <div className="text-xs font-mono uppercase tracking-[0.20em] mb-2.5" style={{ color: "rgba(229,233,240,0.65)" }}>
              How to Access
            </div>
            <div className="space-y-2">
              {[
                "Visit the link above and accept the terms",
                "Enter your access code to unlock the runtime",
                "Submit your content and start your analysis",
              ].map((step, i) => (
                <div key={i} className="flex items-start gap-3">
                  <span className="text-xs font-mono font-bold shrink-0 mt-0.5 w-3 text-right" style={{ color: `${cyan}0.40)` }}>{i + 1}.</span>
                  <span className="text-xs font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.68)" }}>{step}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 text-xs font-mono" style={{ color: "rgba(229,233,240,0.68)" }}>
              {maxUses === 1 ? "Your code is single-use." : `Your code allows ${maxUses} uses.`} Once you run your analysis, your session is preserved in view-only mode.
            </div>
          </div>
        </div>

        <div style={{ height: "1px", background: "linear-gradient(90deg, transparent, rgba(45,212,216,0.15), transparent)" }} />

        <div className="px-5 py-4" style={{ background: "rgba(4,7,12,0.50)" }}>
          <div className="text-xs font-mono leading-relaxed mb-3" style={{ color: "rgba(229,233,240,0.62)" }}>
            Disclaimer: This is a private beta access invitation. Results generated by RESONANCE are for informational and analysis purposes only. This session and its outputs may be retained for audit and compliance review. Access is non-transferable.
          </div>
          <div style={{ height: "1px", background: `${cyan}0.08)`, marginBottom: "12px" }} />
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono tracking-[0.15em]" style={{ color: `${cyan}0.28)` }}>
              RESONANCE - Confidential
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 mt-4">
        <Button
          data-testid="button-copy-template"
          size="sm"
          onClick={handleCopy}
          className="font-mono text-xs gap-1.5"
          style={copied
            ? { background: "rgba(34,197,94,0.15)", color: "rgba(134,239,172,0.80)", border: "1px solid rgba(34,197,94,0.25)" }
            : { background: "rgba(45,212,216,0.12)", color: "rgba(45,212,216,0.88)", border: "1px solid rgba(45,212,216,0.38)" }}
        >
          {copied ? <><Check className="w-3 h-3" />Copied!</> : <><Mail className="w-3 h-3" />Copy as Text</>}
        </Button>
        <Button
          data-testid="button-text-invite"
          size="sm"
          onClick={handleTextInvite}
          className="font-mono text-xs gap-1.5"
          style={{ background: "rgba(225,29,72,0.12)", color: "rgba(225,29,72,0.80)", border: "1px solid rgba(225,29,72,0.25)" }}
        >
          <MessageSquare className="w-3 h-3" />Send via Text
        </Button>
        <button
          data-testid="button-dismiss-template-footer"
          onClick={onDismiss}
          className="text-xs font-mono text-muted-foreground hover:text-muted-foreground transition-colors"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

const PAIN_POINT_OPTIONS = [
  "burnout", "decision fatigue", "workplace conflict", "time management",
  "emotional regulation", "communication", "leadership", "imposter syndrome",
  "work-life balance", "team dynamics", "career transition", "stress management",
];

export default function AdminInvites() {
  const { toast } = useToast();
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [inviteRunMode, setInviteRunMode] = useState<"" | "focused" | "full_protocol">("");
  const [creditGrant, setCreditGrant] = useState("");
  const [templateCode, setTemplateCode] = useState<{ code: string; maxUses: number; expiresAt: string | null } | null>(null);
  const [templateRecipient, setTemplateRecipient] = useState("");
  const [graphicCode, setGraphicCode] = useState<{ code: string; label: string | null; maxUses: number; expiresAt: string | null } | null>(null);

  const [requiresIntake, setRequiresIntake] = useState(true);
  const [personalized, setPersonalized] = useState(false);
  const [pName, setPName] = useState("");
  const [pAge, setPAge] = useState("");
  const [pProfession, setPProfession] = useState("");
  const [pIndustry, setPIndustry] = useState("");
  const [pPainPoints, setPPainPoints] = useState<string[]>([]);
  const [pCustomPainPoint, setPCustomPainPoint] = useState("");
  const [pSituation, setPSituation] = useState("");
  const [pitchPreview, setPitchPreview] = useState<string | null>(null);
  const [pitchEditing, setPitchEditing] = useState(false);
  const [generatingPitch, setGeneratingPitch] = useState(false);
  const [pendingInviteCode, setPendingInviteCode] = useState<InviteCode | null>(null);

  const { data: codes = [], isLoading } = useQuery<InviteCode[]>({
    queryKey: ["/api/admin/invites"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/invites");
      if (!res.ok) throw new Error("Failed to load codes");
      return res.json();
    },
  });

  const resetPersonalizedForm = () => {
    setPName("");
    setPAge("");
    setPProfession("");
    setPIndustry("");
    setPPainPoints([]);
    setPCustomPainPoint("");
    setPSituation("");
    setPitchPreview(null);
    setPitchEditing(false);
    setPendingInviteCode(null);
  };

  const generateMutation = useMutation({
    mutationFn: async () => {
      const parsedMaxUses = parseInt(maxUses, 10);
      if (isNaN(parsedMaxUses) || parsedMaxUses < 1) throw new Error("Max uses must be at least 1");
      const body: Record<string, unknown> = { label: label.trim() || undefined, maxUses: parsedMaxUses, adaptiveCalibrationEnabled: requiresIntake };
      if (customCode.trim()) body.customCode = customCode.trim();
      if (inviteRunMode) body.runMode = inviteRunMode;
      const parsedCreditGrant = parseInt(creditGrant, 10);
      if (!isNaN(parsedCreditGrant) && parsedCreditGrant > 0) body.creditGrant = parsedCreditGrant;
      const res = await adminFetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ message: "Failed to generate code" }));
        throw new Error(data.message || "Failed to generate code");
      }
      return res.json();
    },
    onSuccess: (code: InviteCode) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
      if (personalized && pName.trim()) {
        setPendingInviteCode(code);
        handleGeneratePitch(code);
      } else {
        setTemplateCode({ code: code.code, maxUses: code.maxUses, expiresAt: code.expiresAt ?? null });
        setTemplateRecipient(recipientEmail.trim());
        setLabel("");
        setMaxUses("");
        setCustomCode("");
        setRecipientEmail("");
        setInviteRunMode("");
        setCreditGrant("");
        toast({ title: "Code generated", description: `Code: ${code.code}` });
      }
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const handleGeneratePitch = async (inviteCode?: InviteCode) => {
    setGeneratingPitch(true);
    try {
      const res = await adminFetch("/api/admin/invites/generate-pitch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientName: pName.trim(),
          age: pAge ? parseInt(pAge, 10) : undefined,
          profession: pProfession.trim() || undefined,
          industry: pIndustry.trim() || undefined,
          painPoints: pPainPoints.length > 0 ? pPainPoints : undefined,
          situationDescription: pSituation.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("Failed to generate pitch");
      const data = await res.json();
      setPitchPreview(data.pitch);
      setPitchEditing(true);
      if (inviteCode) setPendingInviteCode(inviteCode);
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to generate pitch", variant: "destructive" });
    } finally {
      setGeneratingPitch(false);
    }
  };

  const handleConfirmPersonalization = async () => {
    if (!pendingInviteCode || !pitchPreview) return;
    try {
      const res = await adminFetch(`/api/admin/invites/${pendingInviteCode.id}/personalization`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientName: pName.trim(),
          age: pAge ? parseInt(pAge, 10) : undefined,
          profession: pProfession.trim() || undefined,
          industry: pIndustry.trim() || undefined,
          painPoints: pPainPoints.length > 0 ? pPainPoints : undefined,
          situationDescription: pSituation.trim() || undefined,
          generatedPitch: pitchPreview,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ message: "Failed to save" }));
        throw new Error(data.message);
      }
      toast({ title: "Personalized invite created", description: `Code: ${pendingInviteCode.code} for ${pName.trim()}` });
      setTemplateCode({ code: pendingInviteCode.code, maxUses: pendingInviteCode.maxUses, expiresAt: pendingInviteCode.expiresAt ?? null });
      setTemplateRecipient(pName.trim());
      setLabel("");
      setMaxUses("");
      setCustomCode("");
      setRecipientEmail("");
      setPersonalized(false);
      resetPersonalizedForm();
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to save personalization", variant: "destructive" });
    }
  };

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/invites/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] }),
    onError: () => toast({ title: "Error", description: "Failed to delete code", variant: "destructive" }),
  });

  const updateMaxUsesMutation = useMutation({
    mutationFn: async ({ id, maxUses: newMax }: { id: number; maxUses: number }) => {
      const res = await adminFetch(`/api/admin/invites/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxUses: newMax }),
      });
      if (!res.ok) throw new Error("Failed to update");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
    },
    onError: () => toast({ title: "Error", description: "Failed to update uses", variant: "destructive" }),
  });

  const [ndaCodeId, setNdaCodeId] = useState<number | null>(null);
  const [ndaRequired, setNdaRequired] = useState(false);
  const [ndaVersionId, setNdaVersionId] = useState<number | null>(null);
  const [ndaAccessTier, setNdaAccessTier] = useState("nda_demo");
  const [ndaBlockBeforeAccess, setNdaBlockBeforeAccess] = useState(true);

  const { data: ndaVersionsData } = useQuery({
    queryKey: ["/api/admin/nda/versions"],
    queryFn: () => adminFetch("/api/admin/nda/versions").then(r => r.json()),
  });
  const ndaVersions: NdaVersion[] = Array.isArray(ndaVersionsData?.versions) ? (ndaVersionsData.versions as NdaVersion[]).filter((v) => !v.isRevoked) : [];

  const ndaMutation = useMutation({
    mutationFn: async ({ id }: { id: number }) => {
      const res = await adminFetch(`/api/admin/invites/${id}/nda`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ndaRequired,
          ndaVersionId: ndaRequired ? ndaVersionId : null,
          ndaAccessTier,
          ndaBlockBeforeAccess,
        }),
      });
      if (!res.ok) throw new Error("Failed to update NDA settings");
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "NDA settings saved" });
      setNdaCodeId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
    },
    onError: (err: unknown) => toast({ title: "Failed to save NDA settings", description: err instanceof Error ? err.message : undefined, variant: "destructive" }),
  });

  const openNdaPanel = (code: InviteCode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (ndaCodeId === code.id) { setNdaCodeId(null); return; }
    setNdaCodeId(code.id);
    setNdaRequired(code.ndaRequired ?? false);
    setNdaVersionId(code.ndaVersionId ?? null);
    setNdaAccessTier(code.ndaAccessTier ?? "nda_demo");
    setNdaBlockBeforeAccess(code.ndaBlockBeforeAccess ?? true);
  };

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const editInputRef = useRef<HTMLInputElement>(null);

  const [addRunsId, setAddRunsId] = useState<number | null>(null);
  const [addRunsValue, setAddRunsValue] = useState("");
  const addRunsInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId !== null && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (addRunsId !== null && addRunsInputRef.current) {
      addRunsInputRef.current.focus();
    }
  }, [addRunsId]);

  const startEditing = (code: InviteCode) => {
    setEditingId(code.id);
    setEditValue(String(code.maxUses));
    setAddRunsId(null);
  };

  const startAddRuns = (code: InviteCode) => {
    setAddRunsId(code.id);
    setAddRunsValue("");
    setEditingId(null);
  };

  const commitAddRuns = (code: InviteCode) => {
    if (addRunsId === null) return;
    const runsToAdd = parseInt(addRunsValue, 10);
    if (isNaN(runsToAdd) || runsToAdd < 1) {
      if (addRunsValue.trim() !== "") {
        toast({ title: "Invalid", description: "Enter a positive number of runs to add", variant: "destructive" });
      }
      setAddRunsId(null);
      return;
    }
    const newMax = code.maxUses + runsToAdd;
    setAddRunsId(null);
    updateMaxUsesMutation.mutate({ id: code.id, maxUses: newMax }, {
      onSuccess: () => {
        toast({ title: "Runs added", description: `Added ${runsToAdd} runs to ${code.code} (new max: ${newMax})` });
      },
    });
  };

  const commitEdit = (code: InviteCode) => {
    if (editingId === null) return;
    const newMax = parseInt(editValue, 10);
    if (isNaN(newMax) || newMax < 1) {
      if (editValue.trim() !== "" && editValue.trim() !== String(code.maxUses)) {
        toast({ title: "Invalid", description: "Max uses must be at least 1", variant: "destructive" });
      }
      setEditingId(null);
      return;
    }
    if (newMax === code.maxUses) {
      setEditingId(null);
      return;
    }
    if (newMax < code.useCount) {
      toast({ title: "Invalid", description: `Cannot set below current uses (${code.useCount})`, variant: "destructive" });
    } else {
      setEditingId(null);
      updateMaxUsesMutation.mutate({ id: code.id, maxUses: newMax }, {
        onSuccess: () => {
          toast({ title: "Uses updated" });
        },
      });
      return;
    }
    setEditingId(null);
  };

  const [emailCodeId, setEmailCodeId] = useState<number | null>(null);

  const handleNativeShare = async (inviteCode: InviteCode) => {
    const appUrl = typeof window !== "undefined" ? window.location.origin : "";
    const shareText = `You've been invited to RESONANCE.\n\nYour access code: ${inviteCode.code}\nValid for 5 days from creation.\n\nVisit ${appUrl}. Accept terms, enter your code, and run your analysis.`;

    if (navigator.share) {
      try {
        const canvas = document.createElement("canvas");
        const W = 1080;
        const H = 1420;
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const cxPos = W / 2;

          const bgGrad = ctx.createRadialGradient(cxPos, 400, 0, cxPos, H / 2, H);
          bgGrad.addColorStop(0, "#0d1520");
          bgGrad.addColorStop(0.4, "#080e16");
          bgGrad.addColorStop(1, "#04060a");
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, W, H);

          ctx.strokeStyle = "rgba(45,212,216,0.04)";
          ctx.lineWidth = 1;
          for (let i = 0; i < W; i += 36) {
            ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, H); ctx.stroke();
          }
          for (let i = 0; i < H; i += 36) {
            ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(W, i); ctx.stroke();
          }

          const topBarGrad = ctx.createLinearGradient(0, 0, 0, 4);
          topBarGrad.addColorStop(0, "rgba(45,212,216,0.6)");
          topBarGrad.addColorStop(1, "rgba(45,212,216,0)");
          ctx.fillStyle = topBarGrad;
          ctx.fillRect(0, 0, W, 4);

          ctx.font = "bold 16px 'Courier New', monospace";
          ctx.fillStyle = "rgba(45,212,216,0.85)";
          ctx.textAlign = "center";
          ctx.fillText("R E S O N A N C E", cxPos, 55);

          const ringY = 400;
          const ringR = 250;

          const outerGlowShare = ctx.createRadialGradient(cxPos, ringY, ringR - 40, cxPos, ringY, ringR + 80);
          outerGlowShare.addColorStop(0, "rgba(45,212,216,0)");
          outerGlowShare.addColorStop(0.5, "rgba(45,212,216,0.06)");
          outerGlowShare.addColorStop(1, "rgba(45,212,216,0)");
          ctx.fillStyle = outerGlowShare;
          ctx.fillRect(cxPos - ringR - 100, ringY - ringR - 100, (ringR + 100) * 2, (ringR + 100) * 2);

          ctx.strokeStyle = "rgba(45,212,216,0.07)";
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(cxPos, ringY, ringR + 45, 0, Math.PI * 2); ctx.stroke();

          ctx.strokeStyle = "rgba(45,212,216,0.12)";
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cxPos, ringY, ringR + 20, 0, Math.PI * 2); ctx.stroke();

          ctx.save();
          ctx.shadowColor = "rgba(45,212,216,0.5)";
          ctx.shadowBlur = 20;
          ctx.strokeStyle = "rgba(45,212,216,0.55)";
          ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.arc(cxPos, ringY, ringR, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();

          ctx.strokeStyle = "rgba(45,212,216,0.15)";
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(cxPos, ringY, ringR - 20, 0, Math.PI * 2); ctx.stroke();

          ctx.strokeStyle = "rgba(45,212,216,0.08)";
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(cxPos, ringY, ringR - 40, 0, Math.PI * 2); ctx.stroke();

          const segments = 21;
          for (let i = 0; i < segments; i++) {
            const angle = (i / segments) * Math.PI * 2 - Math.PI / 2;
            const x1 = cxPos + Math.cos(angle) * (ringR - 15);
            const y1 = ringY + Math.sin(angle) * (ringR - 15);
            const x2 = cxPos + Math.cos(angle) * (ringR + 15);
            const y2 = ringY + Math.sin(angle) * (ringR + 15);
            const alpha = 0.2 + (i / segments) * 0.45;
            ctx.save();
            ctx.shadowColor = `rgba(45,212,216,${alpha * 0.5})`;
            ctx.shadowBlur = 6;
            ctx.strokeStyle = `rgba(45,212,216,${alpha})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
            ctx.restore();
          }

          const coreGlow = ctx.createRadialGradient(cxPos, ringY, 0, cxPos, ringY, 140);
          coreGlow.addColorStop(0, "rgba(45,212,216,0.12)");
          coreGlow.addColorStop(0.5, "rgba(45,212,216,0.04)");
          coreGlow.addColorStop(1, "rgba(45,212,216,0)");
          ctx.fillStyle = coreGlow;
          ctx.fillRect(cxPos - 140, ringY - 140, 280, 280);

          ctx.save();
          ctx.shadowColor = "rgba(45,212,216,0.4)";
          ctx.shadowBlur = 25;
          ctx.font = "bold 80px 'Orbitron', sans-serif";
          ctx.fillStyle = "rgba(45,212,216,0.92)";
          ctx.fillText("UW", cxPos, ringY + 28);
          ctx.restore();

          ctx.font = "15px 'Courier New', monospace";
          ctx.fillStyle = "rgba(45,212,216,0.35)";
          ctx.fillText("21-PHASE ENGINE", cxPos, ringY + 58);

          ctx.save();
          ctx.shadowColor = "rgba(45,212,216,0.3)";
          ctx.shadowBlur = 10;
          ctx.font = "bold 28px 'Orbitron', sans-serif";
          ctx.fillStyle = "rgba(45,212,216,0.95)";
          ctx.fillText("RESONANCE", cxPos, ringY + ringR + 55);
          ctx.restore();

          ctx.font = "bold 14px 'Courier New', monospace";
          ctx.fillStyle = "rgba(255,255,255,0.3)";
          ctx.fillText("AI  INTELLIGENCE  ENGINE", cxPos, ringY + ringR + 80);

          const featStartY = ringY + ringR + 130;
          const feats = ["21-PHASE AI ANALYSIS", "VERIFIED OUTPUT", "MULTI-MODEL COMPARISON", "BEHAVIORAL INTELLIGENCE"];
          feats.forEach((feat, i) => {
            const fy = featStartY + i * 38;
            ctx.fillStyle = "rgba(45,212,216,0.5)";
            ctx.beginPath(); ctx.arc(cxPos - 260, fy - 5, 4, 0, Math.PI * 2); ctx.fill();
            ctx.font = "bold 20px 'Courier New', monospace";
            ctx.fillStyle = "rgba(45,212,216,0.82)";
            ctx.textAlign = "left";
            ctx.fillText(feat, cxPos - 240, fy);
            ctx.textAlign = "center";
          });

          const divGrad = ctx.createLinearGradient(cxPos - 320, 0, cxPos + 320, 0);
          divGrad.addColorStop(0, "rgba(45,212,216,0)");
          divGrad.addColorStop(0.5, "rgba(45,212,216,0.35)");
          divGrad.addColorStop(1, "rgba(45,212,216,0)");
          ctx.strokeStyle = divGrad;
          ctx.lineWidth = 1;
          const divLineY = featStartY + feats.length * 38 + 15;
          ctx.beginPath(); ctx.moveTo(cxPos - 320, divLineY); ctx.lineTo(cxPos + 320, divLineY); ctx.stroke();

          ctx.font = "bold 18px 'Courier New', monospace";
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.fillText("Y O U ' V E   B E E N   I N V I T E D", cxPos, divLineY + 45);

          const shareCodeY = divLineY + 105;
          ctx.save();
          ctx.shadowColor = "rgba(45,212,216,0.35)";
          ctx.shadowBlur = 15;
          ctx.font = "bold 56px 'Orbitron', 'Courier New', monospace";
          ctx.fillStyle = "rgba(45,212,216,0.97)";
          ctx.fillText(inviteCode.code, cxPos, shareCodeY);
          ctx.restore();

          ctx.font = "14px 'Courier New', monospace";
          ctx.fillStyle = "rgba(255,255,255,0.25)";
          ctx.fillText("A C C E S S   C O D E", cxPos, shareCodeY + 35);

          const usesText = inviteCode.maxUses === 1 ? "SINGLE USE" : `${inviteCode.maxUses} USES`;
          ctx.font = "bold 22px 'Orbitron', sans-serif";
          ctx.fillStyle = "rgba(45,212,216,0.95)";
          ctx.fillText(usesText, cxPos, shareCodeY + 75);

          ctx.font = "15px 'Courier New', monospace";
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          if (inviteCode.expiresAt) {
            const expDate = new Date(inviteCode.expiresAt);
            ctx.fillText(`VALID UNTIL ${expDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }).toUpperCase()}`, cxPos, shareCodeY + 105);
          } else {
            ctx.fillText("NO EXPIRATION", cxPos, shareCodeY + 105);
          }

          ctx.font = "bold 20px 'Courier New', monospace";
          ctx.fillStyle = "rgba(45,212,216,0.80)";
          ctx.fillText(typeof window !== "undefined" ? window.location.origin.replace(/^https?:\/\//, "") : "resonance", cxPos, H - 80);

          const footGrad = ctx.createLinearGradient(cxPos - 350, 0, cxPos + 350, 0);
          footGrad.addColorStop(0, "rgba(45,212,216,0)");
          footGrad.addColorStop(0.5, "rgba(45,212,216,0.20)");
          footGrad.addColorStop(1, "rgba(45,212,216,0)");
          ctx.strokeStyle = footGrad;
          ctx.beginPath(); ctx.moveTo(cxPos - 350, H - 55); ctx.lineTo(cxPos + 350, H - 55); ctx.stroke();

          ctx.font = "13px 'Courier New', monospace";
          ctx.fillStyle = "rgba(255,255,255,0.20)";
          ctx.fillText("PRIVATE ACCESS  ·  DO NOT SHARE PUBLICLY", cxPos, H - 35);
        }
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
        const shareData: ShareData = {
          title: "RESONANCE - Invite",
          text: shareText,
        };
        if (blob) {
          const file = new File([blob], `resonance-invite-${inviteCode.code}.png`, { type: "image/png" });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            shareData.files = [file];
          }
        }
        await navigator.share(shareData);
      } catch (err: unknown) {
        if (err instanceof Error && err.name !== "AbortError") {
          toast({ title: "Share failed", description: "Could not share. Try copying the code instead.", variant: "destructive" });
        }
      }
    } else {
      try {
        await navigator.clipboard.writeText(shareText);
        toast({ title: "Copied to clipboard", description: "Share text copied. Paste it to send." });
      } catch {
        toast({ title: "Share unavailable", description: "Native sharing is not supported on this browser.", variant: "destructive" });
      }
    }
  };

  const [expandedCodeId, setExpandedCodeId] = useState<number | null>(null);
  const [sessionsCache, setSessionsCache] = useState<Record<number, { data: InviteSession[] | null; loading: boolean; error: boolean }>>({});

  const toggleExpand = async (codeId: number) => {
    if (expandedCodeId === codeId) {
      setExpandedCodeId(null);
      return;
    }
    setExpandedCodeId(codeId);
    const cached = sessionsCache[codeId];
    if (cached?.data && !cached.error) return;
    setSessionsCache(prev => ({ ...prev, [codeId]: { data: null, loading: true, error: false } }));
    try {
      const res = await adminFetch(`/api/admin/invites/${codeId}/sessions`);
      if (!res.ok) throw new Error("Failed to load sessions");
      const data: InviteSession[] = await res.json();
      setSessionsCache(prev => prev[codeId]?.loading ? { ...prev, [codeId]: { data, loading: false, error: false } } : prev);
    } catch {
      setSessionsCache(prev => prev[codeId]?.loading ? { ...prev, [codeId]: { data: null, loading: false, error: true } } : prev);
    }
  };

  const [showAllCodes, setShowAllCodes] = useState(false);
  const CODE_ROW_LIMIT = 10;
  const { sortedData: sortedCodes, sortConfig: inviteSort, toggleSort: toggleInviteSort } = useSortableTable<InviteCode, "code" | "label" | "useCount" | "createdAt">(
    codes, "createdAt", "desc", {
      code: (a, b) => a.code.localeCompare(b.code),
      label: (a, b) => (a.label ?? "").localeCompare(b.label ?? ""),
      useCount: (a, b) => a.useCount - b.useCount,
      createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    }
  );

  const isExpired = (c: InviteCode) => !!c.isExpired;
  const isFullyUsed = (c: InviteCode) => !!c.isFullyUsed;
  const activeCodes = useMemo(() => codes.filter(c => !isFullyUsed(c) && !isExpired(c)).length, [codes]);
  const totalUses = useMemo(() => codes.reduce((sum, c) => sum + c.useCount, 0), [codes]);

  const inputClass = "bg-white/[0.04] border border rounded-md px-3 py-2.5 text-sm font-mono text-foreground/70 placeholder:text-muted-foreground focus:outline-none focus:border-amber-500/30 transition-colors";

  const sortBtnClass = "text-xs font-mono text-muted-foreground uppercase cursor-pointer select-none hover:text-muted-foreground transition-colors whitespace-nowrap inline-flex items-center gap-1";

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-3xl">
      <WolfPageHeader title="Invite Codes" subtitle="Create shareable codes that let people access the platform. Set usage limits and track who joins." icon={Key} />
      <SectionHelper text="Create and manage invite codes that grant users access to run sessions. Each code can have a usage limit and expires 5 days after creation. Fully-used single-use codes are removed after 24 hours." />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4" data-testid="panel-invite-summary">
        <div className="bg-card rounded-xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <TicketCheck className="w-4 h-4 text-violet-400/70" />
            <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Total Codes</span>
          </div>
          <p className="text-2xl font-mono font-bold text-white/90" data-testid="stat-total-codes">{codes.length}</p>
        </div>
        <div className="bg-card rounded-xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <Zap className="w-4 h-4 text-green-400/70" />
            <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Active</span>
          </div>
          <p className="text-2xl font-mono font-bold text-green-400" data-testid="stat-active-codes">{activeCodes}</p>
        </div>
        <div className="bg-card rounded-xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <Users className="w-4 h-4 text-amber-400/70" />
            <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Total Uses</span>
          </div>
          <p className="text-2xl font-mono font-bold text-amber-400" data-testid="stat-total-uses">{totalUses}</p>
        </div>
      </div>

      <div className="bg-card rounded-xl p-5 space-y-4" data-testid="panel-generate-code">
        <div className="flex items-center gap-2 mb-1">
          <Plus className="w-4 h-4 text-muted-foreground" />
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Generate New Code</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 space-y-1.5">
            <label className="text-xs font-mono text-muted-foreground">Label <span className="text-muted-foreground">(optional)</span></label>
            <input
              data-testid="input-invite-label"
              type="text"
              placeholder="e.g. Beta tester, Press access..."
              value={label}
              onChange={e => setLabel(e.target.value)}
              className={`w-full ${inputClass}`}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-muted-foreground">Max uses</label>
            <input
              data-testid="input-invite-max-uses"
              type="number"
              min={1}
              max={9999}
              value={maxUses}
              placeholder="Max uses"
              onChange={e => setMaxUses(e.target.value)}
              className={`w-full ${inputClass}`}
              style={{ fontSize: "16px" }}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-mono text-muted-foreground">Custom Code <span className="text-muted-foreground">(optional, leave blank to auto-generate)</span></label>
          <input
            data-testid="input-invite-custom-code"
            type="text"
            placeholder="e.g. WOLF2026, VIP-ACCESS..."
            value={customCode}
            onChange={e => setCustomCode(e.target.value.toUpperCase())}
            className={`w-full ${inputClass}`}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-muted-foreground">Run Mode <span className="text-muted-foreground">(optional – leave blank to allow both)</span></label>
            <select
              data-testid="select-invite-run-mode"
              value={inviteRunMode}
              onChange={e => setInviteRunMode(e.target.value as "" | "focused" | "full_protocol")}
              className={`w-full ${inputClass}`}
            >
              <option value="">Both modes allowed</option>
              <option value="focused">Focused only (2 cr)</option>
              <option value="full_protocol">Full Protocol only (6 cr)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-muted-foreground">Credit Grant <span className="text-muted-foreground">(0 = use-count based)</span></label>
            <input
              data-testid="input-invite-credit-grant"
              type="number"
              min={0}
              placeholder="e.g. 10, 30, 100"
              value={creditGrant}
              onChange={e => setCreditGrant(e.target.value)}
              className={`w-full ${inputClass}`}
              style={{ fontSize: "16px" }}
            />
          </div>
        </div>
        {!personalized && (
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-muted-foreground">Recipient <span className="text-muted-foreground">(optional, name or email for the invite template)</span></label>
            <input
              data-testid="input-invite-recipient"
              type="text"
              placeholder="e.g. Jane Smith or jane@example.com"
              value={recipientEmail}
              onChange={e => setRecipientEmail(e.target.value)}
              className={`w-full ${inputClass}`}
            />
          </div>
        )}

        <label className="flex items-center gap-2.5 cursor-pointer select-none" data-testid="toggle-requires-intake">
          <div
            className={`relative w-9 h-5 rounded-full transition-colors ${requiresIntake ? "bg-cyan-500/40" : "bg-white/10"}`}
            onClick={() => setRequiresIntake(!requiresIntake)}
          >
            <div className={`absolute top-0.5 w-4 h-4 rounded-full transition-transform ${requiresIntake ? "translate-x-4 bg-cyan-400" : "translate-x-0.5 bg-white/40"}`} />
          </div>
          <span className="text-xs font-mono text-muted-foreground">Requires Intake</span>
          {requiresIntake && <span className="text-[10px] font-mono text-cyan-400/70">Calibration questionnaire</span>}
        </label>

        <label className="flex items-center gap-2.5 cursor-pointer select-none" data-testid="toggle-personalized">
          <div
            className={`relative w-9 h-5 rounded-full transition-colors ${personalized ? "bg-cyan-500/40" : "bg-white/10"}`}
            onClick={() => { setPersonalized(!personalized); if (personalized) resetPersonalizedForm(); }}
          >
            <div className={`absolute top-0.5 w-4 h-4 rounded-full transition-transform ${personalized ? "translate-x-4 bg-cyan-400" : "translate-x-0.5 bg-white/40"}`} />
          </div>
          <span className="text-xs font-mono text-muted-foreground">Personalized Invite</span>
          {personalized && <span className="text-[10px] font-mono text-cyan-400/70">AI-generated pitch</span>}
        </label>

        {personalized && (
          <div className="space-y-3 rounded-lg p-4" style={{ background: "rgba(45,212,216,0.03)", border: "1px solid rgba(45,212,216,0.12)" }} data-testid="panel-personalized-form">
            <div className="text-xs font-mono text-cyan-400/80 uppercase tracking-widest mb-1">Invitee Profile</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground">Name *</label>
                <input
                  data-testid="input-p-name"
                  type="text"
                  placeholder="e.g. Bradley"
                  value={pName}
                  onChange={e => setPName(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground">Age</label>
                <input
                  data-testid="input-p-age"
                  type="number"
                  min={1}
                  max={120}
                  placeholder="e.g. 34"
                  value={pAge}
                  onChange={e => setPAge(e.target.value)}
                  className={`w-full ${inputClass}`}
                  style={{ fontSize: "16px" }}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground">Profession</label>
                <input
                  data-testid="input-p-profession"
                  type="text"
                  placeholder="e.g. Social Worker"
                  value={pProfession}
                  onChange={e => setPProfession(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground">Industry</label>
                <input
                  data-testid="input-p-industry"
                  type="text"
                  placeholder="e.g. Healthcare"
                  value={pIndustry}
                  onChange={e => setPIndustry(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-mono text-muted-foreground">Pain Points</label>
              <div className="flex flex-wrap gap-1.5">
                {PAIN_POINT_OPTIONS.map(pp => (
                  <button
                    key={pp}
                    data-testid={`tag-painpoint-${pp.replace(/\s+/g, "-")}`}
                    type="button"
                    onClick={() => setPPainPoints(prev => prev.includes(pp) ? prev.filter(p => p !== pp) : [...prev, pp])}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono transition-colors ${
                      pPainPoints.includes(pp)
                        ? "bg-cyan-500/25 text-cyan-300 border border-cyan-500/40"
                        : "bg-card/50 text-muted-foreground border border hover:bg-white/8 hover:text-muted-foreground"
                    }`}
                  >
                    {pp}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 mt-1">
                <input
                  data-testid="input-p-custom-painpoint"
                  type="text"
                  placeholder="Add custom..."
                  value={pCustomPainPoint}
                  onChange={e => setPCustomPainPoint(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && pCustomPainPoint.trim()) {
                      e.preventDefault();
                      const val = pCustomPainPoint.trim().toLowerCase();
                      if (!pPainPoints.includes(val)) setPPainPoints(prev => [...prev, val]);
                      setPCustomPainPoint("");
                    }
                  }}
                  className={`flex-1 ${inputClass} text-xs`}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-mono text-muted-foreground">Situation / Context</label>
              <textarea
                data-testid="input-p-situation"
                placeholder="Describe their current situation, challenges, or what you'd like the pitch to address..."
                value={pSituation}
                onChange={e => setPSituation(e.target.value)}
                rows={3}
                className={`w-full ${inputClass} resize-none`}
              />
            </div>
          </div>
        )}

        {pitchEditing && pitchPreview !== null && pendingInviteCode && (
          <div className="space-y-3 rounded-lg p-4" style={{ background: "rgba(34,197,94,0.04)", border: "1px solid rgba(34,197,94,0.18)" }} data-testid="panel-pitch-preview">
            <div className="flex items-center justify-between">
              <div className="text-xs font-mono text-green-400/80 uppercase tracking-widest">Pitch Preview</div>
              <div className="text-[10px] font-mono text-muted-foreground/60">Code: {pendingInviteCode.code}</div>
            </div>
            <textarea
              data-testid="textarea-pitch-edit"
              value={pitchPreview}
              onChange={e => setPitchPreview(e.target.value)}
              rows={8}
              className={`w-full ${inputClass} resize-y text-xs leading-relaxed`}
            />
            <div className="flex gap-2">
              <Button
                data-testid="button-confirm-pitch"
                size="sm"
                onClick={handleConfirmPersonalization}
                className="font-mono text-xs bg-green-600 hover:bg-green-700"
              >
                <Check className="w-3.5 h-3.5 mr-1.5" />Confirm & Save
              </Button>
              <Button
                data-testid="button-regenerate-pitch"
                size="sm"
                variant="outline"
                onClick={() => handleGeneratePitch(pendingInviteCode)}
                disabled={generatingPitch}
                className="font-mono text-xs border text-muted-foreground"
              >
                {generatingPitch ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                Regenerate
              </Button>
              <Button
                data-testid="button-cancel-pitch"
                size="sm"
                variant="outline"
                onClick={() => { resetPersonalizedForm(); setPersonalized(false); }}
                className="font-mono text-xs border text-muted-foreground"
              >
                Cancel
              </Button>
            </div>
            <div className="text-[10px] font-mono text-muted-foreground/60">
              Preview URL (active after confirming): <span className="text-cyan-400/40 select-all" data-testid="link-preview-url">/invite/preview/{pendingInviteCode.code}</span>
            </div>
          </div>
        )}

        {!pitchEditing && (
          <>
            {!personalized && (
              <div className="text-xs font-mono text-muted-foreground">
                Recipient name personalizes the invite template shown after generation. Leave blank for a generic greeting.
              </div>
            )}
            <Button
              data-testid="button-generate-code"
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending || generatingPitch || !maxUses || parseInt(maxUses, 10) < 1 || (personalized && !pName.trim())}
              size="sm"
              className="font-mono text-xs"
            >
              {generateMutation.isPending || generatingPitch
                ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />{generatingPitch ? "Generating Pitch..." : "Generating..."}</>
                : <><Plus className="w-3.5 h-3.5 mr-2" />{personalized ? "Generate Personalized Code" : "Generate Code"}</>}
            </Button>
          </>
        )}

        {templateCode && (
          <InviteEmailTemplate
            code={templateCode.code}
            recipient={templateRecipient}
            maxUses={templateCode.maxUses}
            expiresAt={templateCode.expiresAt}
            onDismiss={() => setTemplateCode(null)}
          />
        )}
      </div>

      {graphicCode && (
        <InviteShareGraphic
          code={graphicCode.code}
          label={graphicCode.label}
          maxUses={graphicCode.maxUses}
          expiresAt={graphicCode.expiresAt}
          onDismiss={() => setGraphicCode(null)}
        />
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">
            {codes.length} code{codes.length !== 1 ? "s" : ""}
          </span>
        </div>

        <div className="bg-card rounded-xl overflow-hidden">
          <div className="hidden sm:grid grid-cols-4 gap-3 px-4 py-2.5 bg-card border-b border">
            <button className={sortBtnClass} onClick={() => toggleInviteSort("code")} data-testid="sort-invite-code" aria-label="Sort by Code">
              Code{sortIndicator("code", inviteSort)}
            </button>
            <button className={sortBtnClass} onClick={() => toggleInviteSort("label")} data-testid="sort-invite-label" aria-label="Sort by Label">
              Label{sortIndicator("label", inviteSort)}
            </button>
            <button className={`${sortBtnClass} justify-end`} onClick={() => toggleInviteSort("useCount")} data-testid="sort-invite-useCount" aria-label="Sort by Uses">
              Uses{sortIndicator("useCount", inviteSort)}
            </button>
            <button className={`${sortBtnClass} justify-end`} onClick={() => toggleInviteSort("createdAt")} data-testid="sort-invite-createdAt" aria-label="Sort by Date">
              Date{sortIndicator("createdAt", inviteSort)}
            </button>
          </div>
          <div className="flex sm:hidden items-center gap-3 px-4 py-2.5 bg-card border-b border">
            <button className={sortBtnClass} onClick={() => toggleInviteSort("code")} data-testid="sort-invite-code-mobile" aria-label="Sort by Code">
              Code{sortIndicator("code", inviteSort)}
            </button>
            <button className={sortBtnClass} onClick={() => toggleInviteSort("useCount")} data-testid="sort-invite-useCount-mobile" aria-label="Sort by Uses">
              Uses{sortIndicator("useCount", inviteSort)}
            </button>
            <button className={sortBtnClass} onClick={() => toggleInviteSort("createdAt")} data-testid="sort-invite-createdAt-mobile" aria-label="Sort by Date">
              Date{sortIndicator("createdAt", inviteSort)}
            </button>
          </div>

          {isLoading && (
            <div className="flex items-center justify-center gap-2 text-xs font-mono text-muted-foreground py-10">
              <Loader2 className="w-4 h-4 animate-spin" />Loading...
            </div>
          )}

          {!isLoading && codes.length === 0 && (
            <div className="flex flex-col items-center py-10 gap-2">
              <Key className="w-6 h-6 text-white/8" />
              <p className="text-sm text-muted-foreground font-mono">No codes yet. Generate one above.</p>
            </div>
          )}

          <div>
            {(showAllCodes ? sortedCodes : sortedCodes.slice(0, CODE_ROW_LIMIT)).map((code, i) => {
              const expired = isExpired(code);
              const exhausted = code.useCount >= code.maxUses;
              const usagePct = Math.min((code.useCount / Math.max(code.maxUses, 1)) * 100, 100);
              const isExpanded = expandedCodeId === code.id;
              return (
                <div key={code.id}>
                  <div
                    data-testid={`row-invite-${code.id}`}
                    className={`px-4 py-3.5 border-b border transition-colors hover:bg-white/[0.03] cursor-pointer ${
                      i % 2 === 0 ? "bg-transparent" : "bg-white/[0.012]"
                    } ${isExpanded ? "bg-white/[0.04]" : ""} ${expired ? "opacity-50" : ""}`}
                    onClick={() => toggleExpand(code.id)}
                  >
                    <div className="hidden sm:flex items-center gap-4">
                      <button
                        data-testid={`button-expand-${code.id}`}
                        className="p-0.5 text-muted-foreground hover:text-muted-foreground transition-colors shrink-0"
                        aria-label={isExpanded ? "Collapse sessions" : "Expand sessions"}
                        onClick={(e) => { e.stopPropagation(); toggleExpand(code.id); }}
                      >
                        {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                      <div className="flex-1 min-w-0 grid grid-cols-4 gap-3 items-center">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-sm font-mono font-bold tracking-[0.15em] text-foreground/75 truncate" data-testid={`text-code-${code.id}`}>
                            {code.code}
                          </span>
                          <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
                            <CopyButton text={code.code} />
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-mono text-muted-foreground truncate">
                            {code.label || <span className="text-muted-foreground italic">No label</span>}
                          </span>
                          {code.runMode && (
                            <Badge variant="outline" className={`h-3.5 px-1 text-[9px] font-mono shrink-0 ${code.runMode === "full_protocol" ? "text-cyan-400/70 border-cyan-500/20" : "text-green-400/70 border-green-500/20"}`}>
                              {code.runMode === "full_protocol" ? "FULL" : "FOCUSED"}
                            </Badge>
                          )}
                          {code.creditGrant && code.creditGrant > 0 ? (
                            <Badge variant="outline" className="h-3.5 px-1 text-[9px] font-mono shrink-0 text-amber-400/70 border-amber-500/20">
                              {code.creditGrant}cr
                            </Badge>
                          ) : null}
                          {code.ndaRequired ? (
                            <Badge variant="outline" className="h-3.5 px-1.5 text-[9px] font-mono shrink-0 text-violet-400/70 border-violet-500/20 flex items-center gap-0.5" data-testid={`badge-nda-${code.id}`}>
                              <Lock className="w-2 h-2" />
                              NDA{code.ndaAccessTier && NDA_ACCESS_TIER_LABELS[code.ndaAccessTier] ? ` · ${NDA_ACCESS_TIER_LABELS[code.ndaAccessTier]}` : ""}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="space-y-1 min-w-[100px]" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between gap-2 text-xs font-mono">
                            {editingId === code.id ? (
                              <div className="flex items-center gap-1">
                                <span className="text-muted-foreground">{code.useCount}/</span>
                                <input
                                  ref={editInputRef}
                                  data-testid={`input-max-uses-${code.id}`}
                                  type="number"
                                  min={1}
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitEdit(code);
                                    if (e.key === "Escape") setEditingId(null);
                                  }}
                                  onBlur={() => commitEdit(code)}
                                  className="w-10 bg-white/10 border border-amber-500/40 rounded px-1 py-0.5 text-xs font-mono text-amber-300 text-center outline-none focus:border-amber-400"
                                  style={{ fontSize: "16px" }}
                                />
                              </div>
                            ) : addRunsId === code.id ? (
                              <div className="flex items-center gap-1">
                                <span className="text-muted-foreground text-xs">+</span>
                                <input
                                  ref={addRunsInputRef}
                                  data-testid={`input-add-runs-${code.id}`}
                                  type="number"
                                  min={1}
                                  placeholder="0"
                                  value={addRunsValue}
                                  onChange={(e) => setAddRunsValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitAddRuns(code);
                                    if (e.key === "Escape") setAddRunsId(null);
                                  }}
                                  onBlur={() => commitAddRuns(code)}
                                  className="w-10 bg-white/10 border border-green-500/40 rounded px-1 py-0.5 text-xs font-mono text-green-300 text-center outline-none focus:border-green-400"
                                  style={{ fontSize: "16px" }}
                                />
                                <span className="text-muted-foreground/60 text-xs">runs</span>
                              </div>
                            ) : (
                              <span className={`${exhausted ? "text-amber-400/70" : "text-muted-foreground"} flex items-center gap-1 min-w-0`}>
                                <span className="flex-1 min-w-0 truncate block">{code.useCount}/{code.maxUses}</span>
                                <button
                                  data-testid={`button-edit-uses-${code.id}`}
                                  onClick={(e) => { e.stopPropagation(); startEditing(code); }}
                                  className="p-0.5 rounded text-muted-foreground hover:text-amber-400 hover:bg-amber-500/10 transition-colors shrink-0"
                                  aria-label={`Edit max uses for ${code.code}`}
                                  title="Edit max uses"
                                >
                                  <Pencil className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            )}
                            <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono font-bold shrink-0 ${
                              exhausted
                                ? "bg-amber-950/30 border-amber-500/25 text-amber-400/70"
                                : expired
                                  ? "bg-red-950/30 border-red-500/25 text-red-400/70"
                                  : "bg-green-950/30 border-green-500/25 text-green-400/70"
                            }`}>
                              {exhausted ? "FULLY USED" : expired ? "EXPIRED" : "ACTIVE"}
                            </Badge>
                          </div>
                          <Progress
                            value={usagePct}
                            className="h-1.5"
                            data-testid={`progress-invite-${code.id}`}
                          />
                        </div>
                        <div className="flex items-center justify-end gap-3">
                          <div className="text-right">
                            <span className="text-xs font-mono text-muted-foreground block">
                              {new Date(code.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                            </span>
                            {code.expiresAt ? (
                              <span className={`text-[10px] font-mono block ${expired && !exhausted ? "text-red-400/70" : "text-muted-foreground/60"}`}>
                                {new Date(code.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                                {exhausted ? "" : expired ? " · Expired" : (() => {
                                  const remaining = new Date(code.expiresAt).getTime() - Date.now();
                                  if (remaining <= 0) return " · Expired";
                                  const days = Math.floor(remaining / (1000 * 60 * 60 * 24));
                                  const hours = Math.floor((remaining % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                                  if (days > 0) return ` · ${days}d ${hours}h`;
                                  return ` · ${hours}h`;
                                })()}
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono block text-muted-foreground/60">No expiry</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <button
                        data-testid={`button-add-runs-${code.id}`}
                        onClick={(e) => { e.stopPropagation(); startAddRuns(code); }}
                        className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-mono font-bold text-green-400 bg-green-500/10 border border-green-500/20 hover:bg-green-500/20 hover:border-green-500/30 transition-colors shrink-0"
                        aria-label={`Add runs to ${code.code}`}
                        title="Add runs"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Runs</span>
                      </button>
                      <button
                        data-testid={`button-share-code-${code.id}`}
                        onClick={(e) => { e.stopPropagation(); handleNativeShare(code); }}
                        className="p-1.5 rounded text-muted-foreground hover:text-green-400 hover:bg-green-500/10 transition-colors shrink-0"
                        aria-label={`Share invite ${code.code}`}
                        title="Share invite code"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        data-testid={`button-email-code-${code.id}`}
                        onClick={(e) => { e.stopPropagation(); setEmailCodeId(emailCodeId === code.id ? null : code.id); setTemplateRecipient(""); }}
                        className="p-1.5 rounded text-muted-foreground hover:text-blue-400 hover:bg-blue-500/10 transition-colors shrink-0"
                        aria-label={`Generate email for ${code.code}`}
                        title="Generate email template"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </button>
                      <button
                        data-testid={`button-nda-code-${code.id}`}
                        onClick={(e) => openNdaPanel(code, e)}
                        className={`p-1.5 rounded transition-colors shrink-0 ${ndaCodeId === code.id ? "text-violet-400 bg-violet-500/10" : code.ndaRequired ? "text-violet-400/70 hover:text-violet-400 hover:bg-violet-500/10" : "text-muted-foreground hover:text-violet-400 hover:bg-violet-500/10"}`}
                        aria-label={`NDA settings for ${code.code}`}
                        title="NDA settings"
                      >
                        <FileText className="w-3.5 h-3.5" />
                      </button>
                      <button
                        data-testid={`button-graphic-code-${code.id}`}
                        onClick={(e) => { e.stopPropagation(); setGraphicCode({ code: code.code, label: code.label, maxUses: code.maxUses, expiresAt: code.expiresAt }); }}
                        className="p-1.5 rounded text-muted-foreground hover:text-amber-400 hover:bg-amber-500/10 transition-colors shrink-0"
                        aria-label={`Generate share graphic for ${code.code}`}
                        title="Generate share graphic"
                      >
                        <Image className="w-3.5 h-3.5" />
                      </button>
                      <button
                        data-testid={`button-delete-code-${code.id}`}
                        onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(code.id); }}
                        disabled={deleteMutation.isPending}
                        className="p-1.5 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
                        aria-label={`Delete invite code ${code.code}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex sm:hidden flex-col gap-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          data-testid={`button-expand-${code.id}-mobile`}
                          className="p-0.5 text-muted-foreground hover:text-muted-foreground transition-colors shrink-0"
                          aria-label={isExpanded ? "Collapse sessions" : "Expand sessions"}
                          onClick={(e) => { e.stopPropagation(); toggleExpand(code.id); }}
                        >
                          {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>
                        <span className="text-sm font-mono font-bold tracking-[0.15em] text-foreground/75 truncate min-w-0" data-testid={`text-code-${code.id}-mobile`}>
                          {code.code}
                        </span>
                        <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
                          <CopyButton text={code.code} />
                        </span>
                        <span className="text-xs font-mono text-muted-foreground truncate min-w-0 ml-1">
                          {code.label || <span className="text-muted-foreground italic">No label</span>}
                        </span>
                      </div>

                      <div className="pl-6 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-1.5 text-xs font-mono flex-1 min-w-0">
                            {editingId === code.id ? (
                              <div className="flex items-center gap-1">
                                <span className="text-muted-foreground">{code.useCount}/</span>
                                <input
                                  ref={editInputRef}
                                  data-testid={`input-max-uses-${code.id}-mobile`}
                                  type="number"
                                  min={1}
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitEdit(code);
                                    if (e.key === "Escape") setEditingId(null);
                                  }}
                                  onBlur={() => commitEdit(code)}
                                  className="w-10 bg-white/10 border border-amber-500/40 rounded px-1 py-0.5 text-xs font-mono text-amber-300 text-center outline-none focus:border-amber-400"
                                  style={{ fontSize: "16px" }}
                                />
                              </div>
                            ) : addRunsId === code.id ? (
                              <div className="flex items-center gap-1">
                                <span className="text-muted-foreground text-xs">+</span>
                                <input
                                  ref={addRunsInputRef}
                                  data-testid={`input-add-runs-${code.id}-mobile`}
                                  type="number"
                                  min={1}
                                  placeholder="0"
                                  value={addRunsValue}
                                  onChange={(e) => setAddRunsValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitAddRuns(code);
                                    if (e.key === "Escape") setAddRunsId(null);
                                  }}
                                  onBlur={() => commitAddRuns(code)}
                                  className="w-10 bg-white/10 border border-green-500/40 rounded px-1 py-0.5 text-xs font-mono text-green-300 text-center outline-none focus:border-green-400"
                                  style={{ fontSize: "16px" }}
                                />
                                <span className="text-muted-foreground/60 text-xs">runs</span>
                              </div>
                            ) : (
                              <span className={`${exhausted ? "text-amber-400/70" : "text-muted-foreground"} flex items-center gap-1 min-w-0`}>
                                <span className="flex-1 min-w-0 truncate block">{code.useCount}/{code.maxUses}</span>
                                <button
                                  data-testid={`button-edit-uses-${code.id}-mobile`}
                                  onClick={(e) => { e.stopPropagation(); startEditing(code); }}
                                  className="p-0.5 rounded text-muted-foreground hover:text-amber-400 hover:bg-amber-500/10 transition-colors shrink-0"
                                  aria-label={`Edit max uses for ${code.code}`}
                                  title="Edit max uses"
                                >
                                  <Pencil className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            )}
                          </div>
                          <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono font-bold shrink-0 ${
                            exhausted
                              ? "bg-amber-950/30 border-amber-500/25 text-amber-400/70"
                              : expired
                                ? "bg-red-950/30 border-red-500/25 text-red-400/70"
                                : "bg-green-950/30 border-green-500/25 text-green-400/70"
                          }`}>
                            {exhausted ? "FULLY USED" : expired ? "EXPIRED" : "ACTIVE"}
                          </Badge>
                          <div className="text-right ml-auto">
                            <span className="text-xs font-mono text-muted-foreground block">
                              {new Date(code.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                            </span>
                            {code.expiresAt ? (
                              <span className={`text-[10px] font-mono block ${expired && !exhausted ? "text-red-400/70" : "text-muted-foreground/60"}`}>
                                {new Date(code.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                                {exhausted ? "" : expired ? " · Expired" : (() => {
                                  const remaining = new Date(code.expiresAt).getTime() - Date.now();
                                  if (remaining <= 0) return " · Expired";
                                  const days = Math.floor(remaining / (1000 * 60 * 60 * 24));
                                  const hours = Math.floor((remaining % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                                  if (days > 0) return ` · ${days}d ${hours}h`;
                                  return ` · ${hours}h`;
                                })()}
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono block text-muted-foreground/60">No expiry</span>
                            )}
                          </div>
                        </div>
                        <Progress
                          value={usagePct}
                          className="h-1.5"
                          data-testid={`progress-invite-${code.id}-mobile`}
                        />
                      </div>

                      <div className="flex items-center gap-1 pl-6" onClick={(e) => e.stopPropagation()}>
                        <button
                          data-testid={`button-add-runs-${code.id}-mobile`}
                          onClick={(e) => { e.stopPropagation(); startAddRuns(code); }}
                          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-mono font-bold text-green-400 bg-green-500/10 border border-green-500/20 hover:bg-green-500/20 hover:border-green-500/30 transition-colors"
                          aria-label={`Add runs to ${code.code}`}
                          title="Add runs"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Runs</span>
                        </button>
                        <button
                          data-testid={`button-share-code-${code.id}-mobile`}
                          onClick={(e) => { e.stopPropagation(); handleNativeShare(code); }}
                          className="p-1.5 rounded text-muted-foreground hover:text-green-400 hover:bg-green-500/10 transition-colors"
                          aria-label={`Share invite ${code.code}`}
                          title="Share invite code"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          data-testid={`button-email-code-${code.id}-mobile`}
                          onClick={(e) => { e.stopPropagation(); setEmailCodeId(emailCodeId === code.id ? null : code.id); setTemplateRecipient(""); }}
                          className="p-1.5 rounded text-muted-foreground hover:text-blue-400 hover:bg-blue-500/10 transition-colors"
                          aria-label={`Generate email for ${code.code}`}
                          title="Generate email template"
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                        <button
                          data-testid={`button-nda-code-${code.id}-mobile`}
                          onClick={(e) => openNdaPanel(code, e)}
                          className={`p-1.5 rounded transition-colors ${ndaCodeId === code.id ? "text-violet-400 bg-violet-500/10" : code.ndaRequired ? "text-violet-400/70 hover:text-violet-400 hover:bg-violet-500/10" : "text-muted-foreground hover:text-violet-400 hover:bg-violet-500/10"}`}
                          aria-label={`NDA settings for ${code.code}`}
                          title="NDA settings"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                        <button
                          data-testid={`button-graphic-code-${code.id}-mobile`}
                          onClick={(e) => { e.stopPropagation(); setGraphicCode({ code: code.code, label: code.label, maxUses: code.maxUses, expiresAt: code.expiresAt }); }}
                          className="p-1.5 rounded text-muted-foreground hover:text-amber-400 hover:bg-amber-500/10 transition-colors"
                          aria-label={`Generate share graphic for ${code.code}`}
                          title="Generate share graphic"
                        >
                          <Image className="w-3.5 h-3.5" />
                        </button>
                        <button
                          data-testid={`button-delete-code-${code.id}-mobile`}
                          onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(code.id); }}
                          disabled={deleteMutation.isPending}
                          className="p-1.5 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          aria-label={`Delete invite code ${code.code}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                  {ndaCodeId === code.id && (
                    <div
                      data-testid={`panel-nda-${code.id}`}
                      className="border-b border px-4 py-4 space-y-4"
                      style={{ background: "rgba(139,92,246,0.04)", borderLeft: "2px solid rgba(139,92,246,0.25)" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-violet-400/70" />
                          <span className="text-xs font-mono uppercase tracking-[0.12em] text-violet-400/70">NDA Settings</span>
                          <span className="text-[10px] font-mono text-muted-foreground/60">{code.code}</span>
                        </div>
                        <button
                          onClick={() => setNdaCodeId(null)}
                          className="p-1 rounded text-muted-foreground/60 hover:text-muted-foreground hover:bg-card transition-colors"
                          data-testid={`button-close-nda-${code.id}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {code.ndaRequired ? (
                        <div className="flex items-start gap-2 px-3 py-2.5 rounded-md text-xs font-mono" style={{ background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.20)" }} data-testid={`status-nda-active-${code.id}`}>
                          <Lock className="w-3 h-3 text-violet-400/70 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <div className="text-violet-300/80 font-semibold">NDA enforcement active</div>
                            <div className="text-violet-200/50">
                              Version ID: {code.ndaVersionId ?? "—"}
                              {code.ndaAccessTier ? ` · Tier: ${NDA_ACCESS_TIER_LABELS[code.ndaAccessTier] ?? code.ndaAccessTier}` : ""}
                              {code.ndaBlockBeforeAccess ? " · Blocks access until signed" : " · Non-blocking (advisory)"}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 px-3 py-2 rounded-md text-xs font-mono" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }} data-testid={`status-nda-inactive-${code.id}`}>
                          <FileText className="w-3 h-3 text-muted-foreground/60 shrink-0" />
                          <span className="text-muted-foreground/60">No NDA currently required for this invite code</span>
                        </div>
                      )}

                      <label className="flex items-center gap-3 cursor-pointer select-none" data-testid={`toggle-nda-required-${code.id}`}>
                        <div
                          className={`relative w-9 h-5 rounded-full transition-colors ${ndaRequired ? "bg-violet-500/40" : "bg-white/10"}`}
                          onClick={() => setNdaRequired(!ndaRequired)}
                        >
                          <div className={`absolute top-0.5 w-4 h-4 rounded-full transition-transform ${ndaRequired ? "translate-x-4 bg-violet-400" : "translate-x-0.5 bg-white/40"}`} />
                        </div>
                        <span className="text-xs font-mono text-muted-foreground">Require NDA</span>
                        {ndaRequired && <span className="text-[10px] font-mono text-violet-400/60">User must accept before accessing</span>}
                      </label>

                      {ndaRequired && (
                        <div className="space-y-3 pl-1">
                          <div className="space-y-1.5">
                            <label className="text-xs font-mono text-muted-foreground">NDA Version</label>
                            {ndaVersions.length === 0 ? (
                              <div className="text-xs font-mono text-muted-foreground/60 italic">No active NDA versions found. Create one in the NDA panel first.</div>
                            ) : (
                              <select
                                data-testid={`select-nda-version-${code.id}`}
                                value={ndaVersionId ?? ""}
                                onChange={e => setNdaVersionId(e.target.value ? Number(e.target.value) : null)}
                                className="w-full bg-white/[0.04] border border rounded-md px-3 py-2 text-xs font-mono text-foreground/70 focus:outline-none focus:border-violet-500/40 transition-colors"
                              >
                                <option value="">— Select a version —</option>
                                {ndaVersions.map(v => (
                                  <option key={v.id} value={v.id}>
                                    {v.agreementName ? `${v.agreementName} v${v.versionNumber}` : `Version ${v.versionNumber}`} · {new Date(v.effectiveDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-mono text-muted-foreground">Access Tier Granted</label>
                            <select
                              data-testid={`select-nda-tier-${code.id}`}
                              value={ndaAccessTier}
                              onChange={e => setNdaAccessTier(e.target.value)}
                              className="w-full bg-white/[0.04] border border rounded-md px-3 py-2 text-xs font-mono text-foreground/70 focus:outline-none focus:border-violet-500/40 transition-colors"
                            >
                              {Object.entries(NDA_ACCESS_TIER_LABELS).map(([value, label]) => (
                                <option key={value} value={value}>{label}</option>
                              ))}
                            </select>
                          </div>

                          <label className="flex items-center gap-3 cursor-pointer select-none" data-testid={`toggle-nda-block-${code.id}`}>
                            <div
                              className={`relative w-9 h-5 rounded-full transition-colors ${ndaBlockBeforeAccess ? "bg-violet-500/40" : "bg-white/10"}`}
                              onClick={() => setNdaBlockBeforeAccess(!ndaBlockBeforeAccess)}
                            >
                              <div className={`absolute top-0.5 w-4 h-4 rounded-full transition-transform ${ndaBlockBeforeAccess ? "translate-x-4 bg-violet-400" : "translate-x-0.5 bg-white/40"}`} />
                            </div>
                            <span className="text-xs font-mono text-muted-foreground">Block access until signed</span>
                            {ndaBlockBeforeAccess
                              ? <span className="text-[10px] font-mono text-violet-400/60">User cannot proceed without accepting</span>
                              : <span className="text-[10px] font-mono text-muted-foreground/60">NDA shown but not enforced</span>}
                          </label>
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          data-testid={`button-save-nda-${code.id}`}
                          size="sm"
                          onClick={() => ndaMutation.mutate({ id: code.id })}
                          disabled={ndaMutation.isPending || (ndaRequired && !ndaVersionId)}
                          className="font-mono text-xs bg-violet-600 hover:bg-violet-700 border-violet-500/30"
                        >
                          {ndaMutation.isPending ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1.5" />}
                          Save NDA Settings
                        </Button>
                        <Button
                          data-testid={`button-cancel-nda-${code.id}`}
                          size="sm"
                          variant="outline"
                          onClick={() => setNdaCodeId(null)}
                          className="font-mono text-xs border text-muted-foreground"
                        >
                          Cancel
                        </Button>
                        {ndaRequired && !ndaVersionId && (
                          <span className="text-[11px] font-mono text-amber-400/60">Select a version to save</span>
                        )}
                      </div>
                    </div>
                  )}
                  {emailCodeId === code.id && (
                    <div
                      data-testid={`panel-email-${code.id}`}
                      className="border-b border px-4 py-3 space-y-3"
                      style={{ background: "rgba(59,130,246,0.03)", borderLeft: "2px solid rgba(59,130,246,0.20)" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="text-xs font-mono uppercase tracking-[0.12em] text-blue-400/50 mb-2">Email Template</div>
                      <div className="flex items-center gap-2">
                        <input
                          data-testid={`input-email-recipient-${code.id}`}
                          type="email"
                          placeholder="Recipient email (optional)"
                          value={templateRecipient}
                          onChange={(e) => setTemplateRecipient(e.target.value)}
                          className="flex-1 bg-white/[0.04] border border rounded px-3 py-1.5 text-[12px] font-mono text-foreground/70 placeholder:text-muted-foreground focus:outline-none focus:border-blue-400/40"
                          style={{ fontSize: "16px" }}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          data-testid={`button-open-mailto-${code.id}`}
                          onClick={() => {
                            const subject = encodeURIComponent("Your RESONANCE Invite");
                            const body = encodeURIComponent(`You've been invited to RESONANCE.\n\nYour access code: ${code.code}\nValid for 5 days from creation.\n\nVisit ${window.location.origin}. Accept terms, enter your code, and run your analysis.\n\n${code.maxUses === 1 ? "This code is single-use." : `This code allows ${code.maxUses} uses.`} Do not share.`);
                            const to = templateRecipient.trim() ? encodeURIComponent(templateRecipient.trim()) : "";
                            window.open(`mailto:${to}?subject=${subject}&body=${body}`, "_blank");
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono bg-blue-500/10 text-blue-400/80 hover:bg-blue-500/20 hover:text-blue-400 transition-colors"
                        >
                          <Mail className="w-3 h-3" />
                          Open in Email
                        </button>
                        <button
                          data-testid={`button-copy-email-${code.id}`}
                          onClick={async () => {
                            const text = `Subject: Your RESONANCE Invite\n\nYou've been invited to RESONANCE.\n\nYour access code: ${code.code}\nValid for 5 days from creation.\n\nVisit ${window.location.origin}. Accept terms, enter your code, and run your analysis.\n\n${code.maxUses === 1 ? "This code is single-use." : `This code allows ${code.maxUses} uses.`} Do not share.`;
                            try {
                              await navigator.clipboard.writeText(text);
                              toast({ title: "Email template copied" });
                            } catch {
                              toast({ title: "Copy failed", variant: "destructive" });
                            }
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-mono bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground/75 transition-colors"
                        >
                          <Copy className="w-3 h-3" />
                          Copy
                        </button>
                        <button
                          data-testid={`button-close-email-${code.id}`}
                          onClick={() => setEmailCodeId(null)}
                          className="ml-auto p-1.5 rounded text-muted-foreground hover:text-muted-foreground hover:bg-white/[0.06] transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                  {isExpanded && (() => {
                    const cache = sessionsCache[code.id];
                    return (
                      <div
                        data-testid={`panel-sessions-${code.id}`}
                        className="border-b border px-4 py-3"
                        style={{ background: "rgba(45,212,216,0.02)", borderLeft: "2px solid rgba(45,212,216,0.15)" }}
                      >
                        {cache?.loading ? (
                          <div className="flex items-center gap-2 py-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400/50" />
                            <span className="text-xs font-mono text-muted-foreground">Loading sessions...</span>
                          </div>
                        ) : cache?.error ? (
                          <div className="flex items-center gap-2 py-2">
                            <span className="text-xs font-mono text-red-400/60">Failed to load sessions</span>
                            <button
                              className="text-xs font-mono text-amber-400/50 hover:text-amber-400 underline transition-colors"
                              onClick={(e) => { e.stopPropagation(); setSessionsCache(prev => { const next = { ...prev }; delete next[code.id]; return next; }); toggleExpand(code.id); setTimeout(() => toggleExpand(code.id), 50); }}
                              data-testid={`button-retry-sessions-${code.id}`}
                            >
                              Retry
                            </button>
                          </div>
                        ) : cache?.data && cache.data.length === 0 ? (
                          <div className="flex items-center gap-2 py-2">
                            <span className="text-xs font-mono text-muted-foreground italic">No sessions yet</span>
                          </div>
                        ) : cache?.data ? (
                          <div className="space-y-1">
                            <div className="text-xs font-mono uppercase tracking-[0.12em] text-muted-foreground mb-2">
                              {cache.data.length} session{cache.data.length !== 1 ? "s" : ""}
                            </div>
                            {cache.data.map((s) => (
                              <Link
                                key={s.id}
                                href={`/sessions/${s.id}`}
                                data-testid={`link-session-${s.id}`}
                                className="flex items-center gap-3 px-3 py-2 rounded-md hover:bg-white/[0.04] transition-colors group"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="text-xs font-mono text-muted-foreground group-hover:text-foreground/70">
                                  #{s.id}
                                </span>
                                <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono font-bold ${
                                  s.status === "completed" ? "bg-green-950/30 border-green-500/25 text-green-400/70" :
                                  s.status === "hardlocked" || s.status === "failed" ? "bg-red-950/30 border-red-500/25 text-red-400/70" :
                                  "bg-amber-950/30 border-amber-500/25 text-amber-400/70"
                                }`}>
                                  {s.status.toUpperCase()}
                                </Badge>
                                {s.subject && (
                                  <span className="text-xs font-mono text-muted-foreground truncate max-w-[200px]" title={s.subject}>{s.subject}</span>
                                )}
                                {s.routeProfile && !s.subject && (
                                  <span className="text-xs font-mono text-muted-foreground">{s.routeProfile}</span>
                                )}
                                <span className="text-xs font-mono text-muted-foreground ml-auto">
                                  {new Date(s.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                                </span>
                                <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-amber-400/50 transition-colors shrink-0" />
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            {sortedCodes.length > CODE_ROW_LIMIT && !showAllCodes && (
              <div className="flex justify-center py-3 border-t border">
                <button className="text-xs font-mono text-muted-foreground hover:text-foreground/75 transition-colors" onClick={() => setShowAllCodes(true)} data-testid="button-show-all-codes">
                  Show all {sortedCodes.length} codes
                </button>
              </div>
            )}
            {showAllCodes && sortedCodes.length > CODE_ROW_LIMIT && (
              <div className="flex justify-center py-3 border-t border">
                <button className="text-xs font-mono text-muted-foreground hover:text-foreground/75 transition-colors" onClick={() => setShowAllCodes(false)} data-testid="button-collapse-codes">
                  Show fewer
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
