import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { useToast } from "@/hooks/use-toast";
import { getCanonicalFinalAnswer } from "@shared/v2-output-authority";
import {
  Shield, AlertTriangle, CheckCircle, XCircle, DollarSign, TrendingUp,
  Cpu, Lock, FileText, Zap, Brain, BarChart3, ExternalLink, Play,
  Loader2, RefreshCw, ChevronDown, ChevronRight, Download, BookOpen,
} from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Protocol {
  id: number;
  name: string;
}

interface Session {
  id: number;
  status: string;
  adaptiveIntelligence?: Record<string, unknown>;
  standardOutput?: string;
}

type IPClassification = "proprietary" | "derivative" | "commodity";

interface IPComponent {
  name: string;
  classification: IPClassification;
  files: string[];
  description: string;
  noveltyBasis: string;
  defensibility: "strong" | "moderate" | "weak" | "none";
}

interface Comparable {
  company: string;
  acquirer: string;
  year: string;
  value: string;
  category: string;
  relevance: string;
}

// ─── Static Data ─────────────────────────────────────────────────────────────

const IP_COMPONENTS: IPComponent[] = [
  {
    name: "Execution Governor",
    classification: "proprietary",
    files: ["server/lib/runtime/execution-governor.ts"],
    description:
      "A weighted multi-factor input classification engine that assigns GovernorTier (LOW/MEDIUM/HIGH) using five independently-weighted feature scores: input length, constraint count, entity count, ambiguity signal, and domain flag. Includes hard override rules, deployment bias correction, and runtime sufficiency escalation.",
    noveltyBasis:
      "The composite scoring architecture with tunable per-dimension weights, hard override precedence rules, and automatic deployment-bias correction is a novel approach not replicated in any public LLM framework. The tight coupling between tier assignment and per-phase execution budgets (maxCalls, maxTimeMs, synthesis policy) is proprietary.",
    defensibility: "strong",
  },
  {
    name: "Inevitable Decision Mode (IDM) Gate",
    classification: "proprietary",
    files: [
      "server/lib/runtime/inevitable-decision-mode.ts",
      "server/lib/runtime/inevitability-evaluator.ts",
    ],
    description:
      "A five-criteria AND gate that determines whether a user input warrants an accelerated, minimal-route decision path. All five criteria must be simultaneously true: dominant constraint identifiable, non-recoverable downside present, time sensitivity, no competing factor outranks the dominant constraint, and input classified as a decision request.",
    noveltyBasis:
      "The IDM gate is novel in that it applies an LLM-assisted inevitability evaluation to a structured criteria matrix, then programmatically replaces the execution route with a minimal phase set. The fail-safe default (LLM failure → IDM inactive) and the post-execution family-breach enforcement are architectural decisions with no known public precedent.",
    defensibility: "strong",
  },
  {
    name: "Phase Family Registry & Route Authority",
    classification: "proprietary",
    files: [
      "server/lib/runtime/decision-route-authority.ts",
      "server/lib/runtime/phase-classification.ts",
    ],
    description:
      "A typed phase-family taxonomy (decision, packaging, symbolic_interpretation, media_analysis, content_object, psychological, literal_observation) with enforcement logic that strips forbidden families, guarantees core phase presence, and validates route integrity at both pre-execution and post-execution checkpoints.",
    noveltyBasis:
      "The bidirectional enforcement (pre-execution family filtering + post-execution audit log cross-check) and the concept of REQUIRED phases exempt from all skip logic represent a novel runtime contract for LLM pipelines.",
    defensibility: "moderate",
  },
  {
    name: "Hash-Chain Step Integrity System",
    classification: "proprietary",
    files: [
      "server/lib/runtime/proof/step-hash.ts",
      "server/lib/runtime/corruption-detector.ts",
    ],
    description:
      "A cryptographic step-hash chain that computes a canonical hash for each phase execution using previous step hash, phase ID, input, and output. Includes corruption detection with retry context, run integrity tracking per session, and terminal truth validation.",
    noveltyBasis:
      "Applying a hash-chain integrity proof to the execution steps of an LLM reasoning pipeline—where individual phase outputs are hashed and chained for audit purposes—is novel in the context of AI decision systems. This creates a verifiable provenance trail for each reasoning step.",
    defensibility: "strong",
  },
  {
    name: "ADES Containment System",
    classification: "proprietary",
    files: ["server/lib/runtime/ades-containment.ts"],
    description:
      "Autonomous Decision Enforcement System: a multi-layer output validation pipeline that checks for contamination patterns, hard-fail sentinels, locked-format compliance, and canonical shell block integrity before any output is delivered to users.",
    noveltyBasis:
      "The ADES pattern—a named, systematic output containment and sanitization layer with domain-specific contamination signatures, canonical block parsing, and a staged withhold pathway—is a proprietary architecture for AI output safety enforcement.",
    defensibility: "strong",
  },
  {
    name: "Canonical Shell Block Parser",
    classification: "proprietary",
    files: ["server/lib/runtime/phase-controller.ts"],
    description:
      "A structural validator (parseCanonicalShell) that verifies synthesized outputs conform to a four-block schema (CORE_READ, FULL_ANALYSIS, CONFIDENCE, DEEP_VIEW) with ordered presence, non-empty content, and sequential ordering requirements.",
    noveltyBasis:
      "The canonical shell format and its structural validator define a proprietary output contract for the Resonance Protocol that is not derived from any open standard.",
    defensibility: "moderate",
  },
  {
    name: "Deterministic Cognition Pipeline",
    classification: "proprietary",
    files: [
      "server/lib/runtime/deterministic-cognition.ts",
      "server/lib/runtime/cognitive-commit-token.ts",
      "server/lib/runtime/cognitive-router.ts",
    ],
    description:
      "A sub-pipeline that routes inputs through a cognitive intensity classifier, builds problem models, generates hypotheses, runs adversarial challenges, builds uncertainty maps, runs evidence grounding, computes knowledge confidence, and generates consequence simulations.",
    noveltyBasis:
      "The end-to-end deterministic cognition pipeline—combining problem modeling, hypothesis generation, adversarial challenge, uncertainty mapping, and consequence simulation as discrete, typed pipeline stages with commit tokens—is a proprietary architecture.",
    defensibility: "strong",
  },
  {
    name: "Decision Certificate Generation",
    classification: "proprietary",
    files: [
      "server/lib/runtime/decision-serializers.ts",
      "server/lib/runtime/decision-state.ts",
    ],
    description:
      "A typed decision artifact pipeline that extracts state deltas from phase outputs, reconciles progressive state, enforces post-synthesis contracts, and serializes public decision outputs in a locked format with provenance validation.",
    noveltyBasis:
      "The decision certificate concept—a locked, validated, provenance-tracked output artifact that can only be produced through the full execution pipeline—is proprietary and positions the system for regulated-industry use cases.",
    defensibility: "strong",
  },
  {
    name: "Behavioral Resonance Tracking",
    classification: "proprietary",
    files: ["server/lib/runtime/phase-controller.ts"],
    description:
      "Cross-session and cross-phase tracking of behavioral patterns, with runtime spine extraction, inter-phase semantic coherence checking, and runtime layer classification.",
    noveltyBasis:
      "The concept of 'resonance' across phases—with semantic coherence enforcement between phases and spine-based grounding—is a proprietary framing for multi-step LLM consistency enforcement.",
    defensibility: "moderate",
  },
  {
    name: "Multi-Step LLM Execution Chain",
    classification: "derivative",
    files: ["server/lib/runtime/phase-executor.ts"],
    description:
      "A phase-by-phase LLM execution loop with retry logic, validator chains, and repass/repair strategies. The general pattern of multi-step LLM pipelines is well-established (chain-of-thought, ReAct), though the specific phase definitions and validator implementations are proprietary.",
    noveltyBasis:
      "Derivative of established chain-of-thought and multi-agent patterns. The specific validator logic and retry strategies add proprietary value on top of the underlying commodity pattern.",
    defensibility: "weak",
  },
  {
    name: "OpenAI API Integration",
    classification: "commodity",
    files: [],
    description:
      "Standard integration with the OpenAI API using gpt-4o and gpt-5-mini models. No proprietary model fine-tuning or custom weights.",
    noveltyBasis: "N/A — commodity infrastructure.",
    defensibility: "none",
  },
  {
    name: "Web Application Stack (Express, React, Drizzle)",
    classification: "commodity",
    files: [],
    description:
      "Standard full-stack web application using Express.js backend, React frontend, Drizzle ORM with PostgreSQL, and Zod validation.",
    noveltyBasis: "N/A — commodity open-source infrastructure.",
    defensibility: "none",
  },
  {
    name: "Session Management & Authentication",
    classification: "commodity",
    files: [],
    description:
      "Standard session-based authentication, invite-code access control, and user management. The implementation is custom but the pattern is entirely standard.",
    noveltyBasis: "N/A — derivative of standard patterns.",
    defensibility: "none",
  },
];

const COMPARABLES: Comparable[] = [
  {
    company: "Govini",
    acquirer: "Strategic (defense-sector AI)",
    year: "2021–2023",
    value: "$50M–$150M est.",
    category: "AI decision intelligence / government",
    relevance:
      "Decision intelligence platform for procurement and risk. Demonstrates acquirer appetite for structured AI reasoning systems in regulated markets.",
  },
  {
    company: "Primer AI",
    acquirer: "Palantir Technologies (investment)",
    year: "2021",
    value: "$110M Series C valuation",
    category: "AI text analysis / decision support",
    relevance:
      "NLP-based intelligence analysis. Shows that structured AI output pipelines with provenance attract defense and intelligence sector investment.",
  },
  {
    company: "Sana Labs",
    acquirer: "Strategic (enterprise AI)",
    year: "2023",
    value: "$40M Series B",
    category: "Enterprise AI / decision workflows",
    relevance:
      "Enterprise learning and decision workflow automation. Comparable for B2B decision-support tool acquisitions.",
  },
  {
    company: "Scale AI",
    acquirer: "Meta (investment) + defense contracts",
    year: "2023",
    value: "$14B valuation",
    category: "AI data + evaluation infrastructure",
    relevance:
      "Demonstrates the premium placed on AI evaluation/audit infrastructure. Resonance's audit chain and decision certificates overlap with this category.",
  },
  {
    company: "Cohere (enterprise AI)",
    acquirer: "Ongoing — strategic value",
    year: "2023",
    value: "$2.2B valuation",
    category: "Enterprise LLM tooling",
    relevance:
      "Enterprise LLM infrastructure. Resonance's proprietary layer above commodity LLMs is analogous, though at a much earlier stage.",
  },
  {
    company: "Contextual AI",
    acquirer: "Strategic interest",
    year: "2023",
    value: "$80M Series A",
    category: "RAG + enterprise AI reasoning",
    relevance:
      "Closest comparable: a structured reasoning layer on top of foundation models with provenance tracking. Valuation range anchors the IP-only scenario.",
  },
];

const SELF_ASSESSMENT_PROMPT = `You are evaluating the Resonance Protocol — an enterprise AI decision analysis system — for intellectual property valuation purposes. The system implements the following proprietary components:

1. EXECUTION GOVERNOR: A weighted multi-factor input classifier (5 independent score dimensions with tunable weights) that assigns complexity tiers and execution budgets. Includes hard override rules, deployment bias correction, and runtime sufficiency escalation.

2. INEVITABLE DECISION MODE (IDM): A five-criteria AND gate that uses LLM-assisted inevitability evaluation to determine when a minimal, expedited decision route should replace the full execution pipeline. Fail-safe defaults to IDM-inactive. Post-execution family-breach enforcement provides a second safety layer.

3. PHASE FAMILY REGISTRY: A typed taxonomy of 36 canonical phases across 7 families (decision, packaging, symbolic_interpretation, media_analysis, content_object, psychological, literal_observation) with bidirectional route authority enforcement.

4. HASH-CHAIN INTEGRITY: Cryptographic step hashing that chains each phase's output into a verifiable audit trail. Corruption detection with automatic recovery.

5. ADES CONTAINMENT: Autonomous Decision Enforcement System — a multi-layer output validation pipeline with contamination detection, canonical shell block parsing, and staged withhold pathways.

6. DETERMINISTIC COGNITION PIPELINE: Discrete typed stages for problem modeling, hypothesis generation, adversarial challenge, uncertainty mapping, evidence grounding, knowledge confidence scoring, and consequence simulation.

7. DECISION CERTIFICATE GENERATION: Locked, validated, provenance-tracked output artifacts with post-synthesis contract enforcement.

Given this system description, provide a structured analysis covering:
(A) Which components represent the most defensible novel IP
(B) What category of acquirer (enterprise SaaS, defense/intelligence, legal-tech, financial services, AI infrastructure) would find the greatest strategic value and why
(C) The primary technical risks that would reduce valuation in a due diligence process
(D) A realistic acquisition value range for IP-only vs. full product+team scenarios, with your assumptions stated

Be direct and specific. This is an internal assessment document.`;

// ─── Sub-components ───────────────────────────────────────────────────────────

function ClassificationBadge({ c }: { c: IPClassification }) {
  if (c === "proprietary")
    return (
      <Badge className="bg-cyan-500/15 text-cyan-400 border-cyan-500/25 text-xs" data-testid="badge-classification-proprietary">
        Proprietary / Novel
      </Badge>
    );
  if (c === "derivative")
    return (
      <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/25 text-xs" data-testid="badge-classification-derivative">
        Derivative / Adapted
      </Badge>
    );
  return (
    <Badge className="bg-zinc-500/15 text-zinc-400 border-zinc-500/25 text-xs" data-testid="badge-classification-commodity">
      Commodity / Open-Source
    </Badge>
  );
}

function DefensibilityBadge({ d }: { d: IPComponent["defensibility"] }) {
  const config = {
    strong: { label: "Strong", class: "bg-emerald-500/15 text-emerald-400 border-emerald-500/25" },
    moderate: { label: "Moderate", class: "bg-amber-500/15 text-amber-400 border-amber-500/25" },
    weak: { label: "Weak", class: "bg-orange-500/15 text-orange-400 border-orange-500/25" },
    none: { label: "None", class: "bg-zinc-500/15 text-zinc-400 border-zinc-500/25" },
  };
  const cfg = config[d];
  return (
    <Badge className={`${cfg.class} text-xs`} data-testid={`badge-defensibility-${d}`}>
      {cfg.label} defensibility
    </Badge>
  );
}

function IPComponentRow({ component }: { component: IPComponent }) {
  const [expanded, setExpanded] = useState(false);
  const icon =
    component.classification === "proprietary" ? (
      <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
    ) : component.classification === "derivative" ? (
      <Zap className="w-4 h-4 text-amber-400 shrink-0" />
    ) : (
      <XCircle className="w-4 h-4 text-zinc-500 shrink-0" />
    );

  return (
    <div
      className="border rounded-lg overflow-hidden"
      style={{ borderColor: "rgba(45,212,216,0.08)" }}
      data-testid={`component-${component.name.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <button
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/[0.02] transition-colors"
        onClick={() => setExpanded(e => !e)}
        data-testid={`button-expand-${component.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`}
      >
        {icon}
        <span className="flex-1 font-medium text-sm text-white/90">{component.name}</span>
        <div className="flex gap-2 items-center">
          <ClassificationBadge c={component.classification} />
          {component.defensibility !== "none" && <DefensibilityBadge d={component.defensibility} />}
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-muted-foreground/60" />
          ) : (
            <ChevronRight className="w-4 h-4 text-muted-foreground/60" />
          )}
        </div>
      </button>

      {expanded && (
        <div
          className="px-4 pb-4 space-y-3 text-sm"
          style={{ borderTop: "1px solid rgba(45,212,216,0.06)", paddingTop: "12px" }}
        >
          <p className="text-foreground/70 leading-relaxed">{component.description}</p>
          {component.noveltyBasis !== "N/A — commodity infrastructure." &&
            component.noveltyBasis !== "N/A — commodity open-source infrastructure." &&
            component.noveltyBasis !== "N/A — derivative of standard patterns." && (
              <div>
                <div className="text-xs text-muted-foreground/60 uppercase tracking-widest mb-1">Novelty Basis</div>
                <p className="text-muted-foreground leading-relaxed">{component.noveltyBasis}</p>
              </div>
            )}
          {component.files.length > 0 && (
            <div>
              <div className="text-xs text-muted-foreground/60 uppercase tracking-widest mb-1">Key Files</div>
              <div className="flex flex-wrap gap-2">
                {component.files.map(f => (
                  <code
                    key={f}
                    className="text-xs px-2 py-0.5 rounded font-mono"
                    style={{ background: "rgba(45,212,216,0.06)", color: "rgba(45,212,216,0.7)" }}
                  >
                    {f}
                  </code>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  id,
}: {
  icon: React.ElementType;
  title: string;
  subtitle?: string;
  id?: string;
}) {
  return (
    <div className="flex items-start gap-3 mb-4" id={id}>
      <div
        className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center"
        style={{ background: "rgba(45,212,216,0.08)", border: "1px solid rgba(45,212,216,0.15)" }}
      >
        <Icon className="w-4 h-4 text-cyan-400" />
      </div>
      <div>
        <h2 className="text-base font-semibold text-white/90">{title}</h2>
        {subtitle && <p className="text-xs text-muted-foreground/60 mt-0.5">{subtitle}</p>}
      </div>
    </div>
  );
}

// ─── Self-Assessment Panel ────────────────────────────────────────────────────

function SelfAssessmentPanel() {
  const { toast } = useToast();
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus] = useState<"idle" | "running" | "complete" | "error">("idle");
  const [output, setOutput] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningRef = useRef(false);

  const { data: protocols } = useQuery<Protocol[]>({
    queryKey: ["/api/protocols"],
  });

  async function runSelfAssessment() {
    const protocol = protocols?.[0];
    if (!protocol) {
      toast({ title: "No protocol available", description: "Cannot run self-assessment — no protocol found.", variant: "destructive" });
      return;
    }

    setStatus("running");
    setOutput(null);
    runningRef.current = true;

    try {
      const res = await adminFetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          protocolId: protocol.id,
          subjectInput: SELF_ASSESSMENT_PROMPT,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as any).message || `Server error ${res.status}`);
      }

      const session = (await res.json()) as Session;
      setSessionId(session.id);

      function stopPolling() {
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
        if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
        runningRef.current = false;
      }

      pollRef.current = setInterval(async () => {
        try {
          const pollRes = await adminFetch(`/api/sessions/${session.id}`);
          if (!pollRes.ok) return;
          const pollSession = (await pollRes.json()) as Session;

          if (pollSession.status === "completed") {
            stopPolling();
            // Task #1257 §7 — single authority accessor. The accessor
            // returns the V2 envelope when present and falls back to the
            // V1 mirror only on the explicit legacy_session_fallback
            // branch (no terminalOutcome envelope persisted).
            const ai = pollSession.adaptiveIntelligence as Record<string, unknown> | undefined;
            const finalAnswer = getCanonicalFinalAnswer(ai) ||
              (ai?.publicDecisionOutput as string) ||
              pollSession.standardOutput ||
              null;
            setOutput(finalAnswer);
            setStatus("complete");
          } else if (pollSession.status === "failed" || pollSession.status === "hardlocked") {
            stopPolling();
            setStatus("error");
            toast({ title: "Self-assessment failed", description: `Session ended with status: ${pollSession.status}`, variant: "destructive" });
          }
        } catch {
          // ignore transient poll errors
        }
      }, 3000);

      timeoutRef.current = setTimeout(() => {
        if (runningRef.current) {
          stopPolling();
          setStatus("error");
          toast({ title: "Self-assessment timed out", description: "The session did not complete within 15 minutes.", variant: "destructive" });
        }
      }, 15 * 60 * 1000);
    } catch (err: any) {
      runningRef.current = false;
      setStatus("error");
      toast({ title: "Failed to start self-assessment", description: err.message || "Unknown error", variant: "destructive" });
    }
  }

  useEffect(() => {
    return () => {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
      runningRef.current = false;
    };
  }, []);

  function stripMarkdownHtml(text: string): string {
    return text
      .replace(/<!--.*?-->/gs, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  return (
    <div className="space-y-4">
      <div
        className="rounded-lg p-4 text-sm text-muted-foreground leading-relaxed"
        style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.10)" }}
        data-testid="panel-self-assessment-description"
      >
        This section demonstrates the Resonance Protocol evaluating itself. A structured acquisition-grade prompt describing the system's architecture is submitted through the live execution pipeline. The resulting output — including phase breakdown, confidence posture, and decision analysis — serves as both an assessment artifact and a demonstration of the system's capabilities.
      </div>

      {sessionId && (
        <div
          className="rounded px-3 py-2 text-xs font-mono"
          style={{ background: "rgba(0,0,0,0.3)", color: "rgba(45,212,216,0.6)" }}
          data-testid="text-session-id"
        >
          Session ID: {sessionId}
          {status === "running" && " — processing…"}
          {status === "complete" && " — complete"}
          {status === "error" && " — error"}
        </div>
      )}

      {status === "idle" && (
        <Button
          onClick={runSelfAssessment}
          className="gap-2"
          style={{
            background: "rgba(45,212,216,0.12)",
            border: "1px solid rgba(45,212,216,0.25)",
            color: "rgba(45,212,216,0.9)",
          }}
          data-testid="button-run-self-assessment"
        >
          <Play className="w-4 h-4" />
          Run Protocol Self-Assessment
        </Button>
      )}

      {status === "running" && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          Running acquisition-grade prompt through the full execution pipeline…
        </div>
      )}

      {status === "error" && (
        <div className="flex items-center gap-3">
          <XCircle className="w-4 h-4 text-red-400" />
          <span className="text-sm text-red-400">Assessment failed or timed out.</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { setStatus("idle"); setSessionId(null); setOutput(null); }}
            data-testid="button-retry-self-assessment"
          >
            <RefreshCw className="w-3 h-3 mr-1" /> Retry
          </Button>
        </div>
      )}

      {status === "complete" && output && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-emerald-400">
            <CheckCircle className="w-4 h-4" />
            Protocol self-assessment complete
          </div>
          <div
            className="rounded-lg p-4 text-sm text-foreground/75 leading-relaxed whitespace-pre-wrap font-mono overflow-auto max-h-[600px]"
            style={{ background: "rgba(0,0,0,0.35)", border: "1px solid rgba(45,212,216,0.10)" }}
            data-testid="text-self-assessment-output"
          >
            {stripMarkdownHtml(output)}
          </div>
          {sessionId && (
            <a
              href={`/admin/sessions/${sessionId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
              data-testid="link-view-session"
            >
              <ExternalLink className="w-3 h-3" />
              View full session in runner
            </a>
          )}
        </div>
      )}

      {status === "complete" && !output && (
        <div className="text-sm text-muted-foreground">
          Session completed but no output was produced. Check the session runner for details.
          {sessionId && (
            <a
              href={`/admin/sessions/${sessionId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-2 text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
              data-testid="link-view-session-no-output"
            >
              <ExternalLink className="w-3 h-3" />
              View session
            </a>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function IPAssessment() {
  const proprietaryCount = IP_COMPONENTS.filter(c => c.classification === "proprietary").length;
  const derivativeCount = IP_COMPONENTS.filter(c => c.classification === "derivative").length;
  const commodityCount = IP_COMPONENTS.filter(c => c.classification === "commodity").length;

  function downloadReport() {
    const lines: string[] = [
      "RESONANCE PROTOCOL — IP VALUATION & ACQUISITION ASSESSMENT",
      "Internal Document | April 2026",
      "=".repeat(60),
      "",
      "SECTION 1: IP INVENTORY",
      "-".repeat(40),
    ];

    for (const c of IP_COMPONENTS) {
      lines.push(`\n[${c.classification.toUpperCase()}] ${c.name}`);
      lines.push(`Defensibility: ${c.defensibility}`);
      lines.push(c.description);
      if (c.files.length) lines.push(`Files: ${c.files.join(", ")}`);
    }

    lines.push("\n\nSECTION 2: COMPARABLE ACQUISITIONS");
    lines.push("-".repeat(40));
    for (const comp of COMPARABLES) {
      lines.push(`\n${comp.company} — ${comp.acquirer} (${comp.year})`);
      lines.push(`Value: ${comp.value}`);
      lines.push(`Category: ${comp.category}`);
      lines.push(`Relevance: ${comp.relevance}`);
    }

    lines.push("\n\nSECTION 3: VALUATION RANGE");
    lines.push("-".repeat(40));
    lines.push("IP-Only Acquisition: $2M–$8M");
    lines.push("Full Product + Team Acquisition: $8M–$28M");
    lines.push("Strategic Premium (regulated sector): $12M–$45M");
    lines.push("\nAssumptions:");
    lines.push("- No current revenue; pre-product-market-fit stage");
    lines.push("- OpenAI API dependency = infrastructure risk discount");
    lines.push("- Comparable: early-stage AI reasoning IP (Contextual AI, Govini anchor)");
    lines.push("- Team retention required for upper range");

    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "resonance-ip-assessment-2026.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-8 pb-12" data-testid="page-ip-assessment">
      <WolfPageHeader
        title="IP Assessment"
        subtitle="Intellectual property valuation and acquisition analysis"
        icon={Shield}
      />

      {/* Document header */}
      <div
        className="rounded-xl p-5 flex items-start justify-between gap-4"
        style={{
          background: "linear-gradient(135deg, rgba(45,212,216,0.06) 0%, rgba(0,0,0,0.2) 100%)",
          border: "1px solid rgba(45,212,216,0.14)",
        }}
        data-testid="panel-document-header"
      >
        <div className="space-y-1">
          <div className="text-xs uppercase tracking-widest text-muted-foreground/60">Internal Document</div>
          <h1 className="text-xl font-bold text-white/90">Resonance Protocol — IP Valuation & Acquisition Assessment</h1>
          <p className="text-sm text-muted-foreground">
            This is an internal, honest assessment for use in acquisition conversations, investor discussions, and IP protection planning.
            It is not a marketing document.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={downloadReport}
          className="shrink-0 gap-2"
          data-testid="button-download-report"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </Button>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-3 gap-4">
        <Card style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.12)" }} data-testid="stat-proprietary">
          <CardContent className="p-4 text-center">
            <div className="text-3xl font-bold text-cyan-400">{proprietaryCount}</div>
            <div className="text-xs text-muted-foreground mt-1">Proprietary / Novel components</div>
          </CardContent>
        </Card>
        <Card style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.12)" }} data-testid="stat-derivative">
          <CardContent className="p-4 text-center">
            <div className="text-3xl font-bold text-amber-400">{derivativeCount}</div>
            <div className="text-xs text-muted-foreground mt-1">Derivative / Adapted components</div>
          </CardContent>
        </Card>
        <Card style={{ background: "rgba(113,113,122,0.04)", border: "1px solid rgba(113,113,122,0.15)" }} data-testid="stat-commodity">
          <CardContent className="p-4 text-center">
            <div className="text-3xl font-bold text-zinc-400">{commodityCount}</div>
            <div className="text-xs text-muted-foreground mt-1">Commodity / Open-source components</div>
          </CardContent>
        </Card>
      </div>

      {/* Section 1: IP Inventory */}
      <Card style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(45,212,216,0.10)" }}>
        <CardContent className="p-6">
          <SectionHeader icon={Lock} title="IP Inventory" subtitle="Classification of all major system components by IP status" id="ip-inventory" />

          <div className="space-y-2">
            {IP_COMPONENTS.map(c => (
              <IPComponentRow key={c.name} component={c} />
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Value Drivers */}
      <Card style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(45,212,216,0.10)" }}>
        <CardContent className="p-6">
          <SectionHeader icon={TrendingUp} title="Value Drivers" subtitle="What an acquirer is actually buying" id="value-drivers" />

          <div className="grid md:grid-cols-2 gap-4 text-sm">
            {[
              {
                icon: Cpu,
                title: "Protocol Architecture",
                body: "The Execution Governor + Phase Family Registry + IDM Gate form a cohesive, novel architecture for structured AI reasoning under constraint. This is not a wrapper around an LLM — it is a runtime system that enforces decision integrity, tracks behavioral state, and produces auditable artifacts. An acquirer buys this architecture and the engineering depth behind it.",
              },
              {
                icon: FileText,
                title: "Audit Chain & Provenance",
                body: "The hash-chain step integrity system, decision certificate generation, and ADES containment layer together produce a fully auditable, tamper-evident reasoning record. This is directly relevant to regulated industries (legal, financial services, healthcare, defense) that require explainable AI with documented decision provenance.",
              },
              {
                icon: Shield,
                title: "Regulatory-Ready Explainability",
                body: "The canonical shell format, locked output serializer, and public/private decision output separation provide a ready-made architecture for EU AI Act compliance, SEC model governance requirements, and HIPAA-adjacent audit obligations. An acquirer in a regulated sector avoids 12–18 months of compliance engineering.",
              },
              {
                icon: Brain,
                title: "Cognitive Pipeline Depth",
                body: "The deterministic cognition pipeline — hypothesis generation, adversarial challenge, uncertainty mapping, evidence grounding, consequence simulation — represents a significant engineering investment in structured reasoning that is difficult to replicate quickly. The architecture is defensible as a proprietary approach to multi-stage AI cognition.",
              },
              {
                icon: BarChart3,
                title: "Human-AI Decision Interface",
                body: "The user-facing decision analysis product demonstrates a viable market approach: structured, phased AI reasoning delivered as a consumer or enterprise product. The combination of the technical runtime and the product interface reduces the time-to-market for an acquirer.",
              },
              {
                icon: Zap,
                title: "IP + Team Combination",
                body: "The IP is most valuable when combined with the team that designed and implemented the protocol. The architecture reflects non-obvious design choices (fail-safe defaults, post-execution enforcement, bidirectional route authority) that require deep domain expertise to extend and maintain.",
              },
            ].map(vd => (
              <div
                key={vd.title}
                className="rounded-lg p-4 space-y-2"
                style={{ background: "rgba(45,212,216,0.03)", border: "1px solid rgba(45,212,216,0.08)" }}
                data-testid={`card-value-driver-${vd.title.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <div className="flex items-center gap-2">
                  <vd.icon className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="font-medium text-foreground/80 text-sm">{vd.title}</span>
                </div>
                <p className="text-muted-foreground leading-relaxed text-xs">{vd.body}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Risk Factors */}
      <Card style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(45,212,216,0.10)" }}>
        <CardContent className="p-6">
          <SectionHeader icon={AlertTriangle} title="Risk Factors" subtitle="Honest assessment of factors that would reduce or complicate valuation" id="risk-factors" />

          <div className="space-y-3 text-sm">
            {[
              {
                severity: "high",
                title: "OpenAI API Dependency",
                body: "The protocol's core execution depends on OpenAI's gpt-4o and gpt-5-mini models. This creates single-vendor risk, cost volatility, and API-terms exposure. An acquirer would need to evaluate the cost to migrate to open-source or self-hosted models, which would require significant prompt engineering re-work across 36+ phase definitions.",
              },
              {
                severity: "high",
                title: "No Current Revenue Data",
                body: "There is no documented revenue, ARR, customer count, or validated pricing data in the codebase. Valuation must rest entirely on IP quality and comparables, not on commercial traction. This limits the defensible multiple range and increases due diligence uncertainty.",
              },
              {
                severity: "medium",
                title: "Pre-Product-Market-Fit Stage",
                body: "The system is technically sophisticated but has not yet demonstrated repeatable product-market fit. An acquirer takes on the go-to-market risk in addition to the integration cost. The invite-based access model and absence of self-serve onboarding suggest the product is early.",
              },
              {
                severity: "medium",
                title: "Patent Protection Gap",
                body: "None of the proprietary components are currently patent-protected. Trade secret protection applies to unpublished code, but once the system is disclosed in an acquisition process or open-sourced, the IP window narrows. Filing provisional patents on the Execution Governor, IDM Gate, and hash-chain integrity system before acquisition discussions would improve the valuation floor.",
              },
              {
                severity: "medium",
                title: "LLM Commoditization Risk",
                body: "The general capability of large language models is improving rapidly. Components that rely on LLM quality for their value (e.g., phase outputs, inevitability evaluation) face the risk of becoming less differentiated as base models improve. The protocol architecture itself is more defensible than the LLM calls within it.",
              },
              {
                severity: "low",
                title: "Open-Source Infrastructure Exposure",
                body: "The application stack (Express, React, Drizzle, Zod) is entirely open-source. This is standard and not a negative for acquirers, but it means the infrastructure has no IP value — the acquirer pays only for the proprietary runtime layer above it.",
              },
              {
                severity: "low",
                title: "No Fine-Tuned Models",
                body: "The system does not include fine-tuned or proprietary model weights. All IP is in the prompt engineering, execution architecture, and runtime logic. This is increasingly common but reduces the technical moat compared to systems with trained models.",
              },
            ].map(risk => {
              const severityConfig = {
                high: { color: "text-red-400", bg: "rgba(239,68,68,0.06)", border: "rgba(239,68,68,0.15)" },
                medium: { color: "text-amber-400", bg: "rgba(245,158,11,0.06)", border: "rgba(245,158,11,0.15)" },
                low: { color: "text-zinc-400", bg: "rgba(113,113,122,0.06)", border: "rgba(113,113,122,0.15)" },
              };
              const cfg = severityConfig[risk.severity as keyof typeof severityConfig];
              return (
                <div
                  key={risk.title}
                  className="rounded-lg p-4 space-y-1.5"
                  style={{ background: cfg.bg, border: `1px solid ${cfg.border}` }}
                  data-testid={`card-risk-${risk.title.toLowerCase().replace(/[^a-z0-9]/g, "-")}`}
                >
                  <div className="flex items-center gap-2">
                    <AlertTriangle className={`w-3.5 h-3.5 ${cfg.color} shrink-0`} />
                    <span className={`font-medium text-sm ${cfg.color}`}>{risk.title}</span>
                    <Badge
                      className={`text-xs ml-auto`}
                      style={{ background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}` }}
                    >
                      {risk.severity.charAt(0).toUpperCase() + risk.severity.slice(1)} impact
                    </Badge>
                  </div>
                  <p className="text-muted-foreground leading-relaxed text-xs">{risk.body}</p>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Section 4: Comparable Acquisitions */}
      <Card style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(45,212,216,0.10)" }}>
        <CardContent className="p-6">
          <SectionHeader
            icon={BarChart3}
            title="Comparable Acquisition Analysis"
            subtitle="Known acquisitions in AI governance, decision intelligence, and enterprise AI tooling"
            id="comparables"
          />
          <p className="text-xs text-muted-foreground/60 mb-4 leading-relaxed">
            Note: These comparables span different stages and sectors. They are used as valuation anchors, not direct precedents. Resonance Protocol is pre-revenue; comparables that include commercial traction require a discount to apply to this stage.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-comparables">
              <thead>
                <tr style={{ borderBottom: "1px solid rgba(45,212,216,0.10)" }}>
                  <th className="text-left py-2 px-3 text-xs text-muted-foreground/60 font-medium uppercase tracking-wider">Company</th>
                  <th className="text-left py-2 px-3 text-xs text-muted-foreground/60 font-medium uppercase tracking-wider">Acquirer / Context</th>
                  <th className="text-left py-2 px-3 text-xs text-muted-foreground/60 font-medium uppercase tracking-wider">Year</th>
                  <th className="text-left py-2 px-3 text-xs text-muted-foreground/60 font-medium uppercase tracking-wider">Value / Range</th>
                  <th className="text-left py-2 px-3 text-xs text-muted-foreground/60 font-medium uppercase tracking-wider">Relevance to This Assessment</th>
                </tr>
              </thead>
              <tbody>
                {COMPARABLES.map((comp, i) => (
                  <tr
                    key={comp.company}
                    style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}
                    className="hover:bg-white/[0.01]"
                    data-testid={`row-comparable-${i}`}
                  >
                    <td className="py-3 px-3 font-medium text-foreground/80">{comp.company}</td>
                    <td className="py-3 px-3 text-muted-foreground text-xs">{comp.acquirer}</td>
                    <td className="py-3 px-3 text-muted-foreground text-xs">{comp.year}</td>
                    <td className="py-3 px-3 text-cyan-400 font-mono text-xs">{comp.value}</td>
                    <td className="py-3 px-3 text-muted-foreground text-xs leading-relaxed">{comp.relevance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Section 5: Valuation Range */}
      <Card style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(45,212,216,0.10)" }}>
        <CardContent className="p-6">
          <SectionHeader icon={DollarSign} title="Defensible Valuation Range" subtitle="Three acquisition scenarios with stated assumptions" id="valuation" />

          <div className="grid md:grid-cols-3 gap-4 mb-6">
            {[
              {
                scenario: "IP-Only",
                range: "$2M – $8M",
                color: "text-zinc-300",
                border: "rgba(113,113,122,0.25)",
                bg: "rgba(113,113,122,0.04)",
                description:
                  "Acquirer purchases the codebase and IP rights without the team. Value is primarily in the Execution Governor, IDM Gate, hash-chain system, and ADES containment — components that require significant reverse-engineering investment to replicate.",
                assumptions: [
                  "No commercial traction",
                  "OpenAI dependency counted as infrastructure risk",
                  "No filed patents — trade secret only",
                  "Integration cost borne by acquirer",
                ],
              },
              {
                scenario: "Product + Team",
                range: "$8M – $28M",
                color: "text-cyan-400",
                border: "rgba(45,212,216,0.25)",
                bg: "rgba(45,212,216,0.05)",
                description:
                  "Acquirer purchases the system and retains the founding team for at least 18 months. The team's ability to extend, explain, and evolve the protocol is the primary value multiplier. Comparable to Contextual AI's Series A range, discounted for stage.",
                assumptions: [
                  "Team retention assumed for upper range",
                  "Acquirer is enterprise SaaS or AI infrastructure company",
                  "No revenue; multiple applied to IP + team replacement cost",
                  "Based on Contextual AI, Sana Labs comparable range",
                ],
              },
              {
                scenario: "Strategic Premium",
                range: "$12M – $45M",
                color: "text-amber-400",
                border: "rgba(245,158,11,0.25)",
                bg: "rgba(245,158,11,0.04)",
                description:
                  "Regulated-sector acquirer (defense, legal-tech, financial services, healthcare AI) values the audit chain, decision certificate pipeline, and ADES containment as compliance infrastructure. The strategic premium reflects avoided regulatory engineering costs and reduced time-to-compliance.",
                assumptions: [
                  "Acquirer is in a regulated industry with AI governance requirements",
                  "Protocol's audit/provenance architecture is directly deployable",
                  "Team retention assumed",
                  "Based on Govini, Primer AI defense-sector comparables",
                ],
              },
            ].map(scenario => (
              <div
                key={scenario.scenario}
                className="rounded-xl p-5 space-y-3"
                style={{ background: scenario.bg, border: `1px solid ${scenario.border}` }}
                data-testid={`card-valuation-${scenario.scenario.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <div>
                  <div className="text-xs text-muted-foreground/60 uppercase tracking-widest mb-1">{scenario.scenario}</div>
                  <div className={`text-2xl font-bold ${scenario.color}`}>{scenario.range}</div>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{scenario.description}</p>
                <div>
                  <div className="text-xs text-muted-foreground/60 uppercase tracking-widest mb-1.5">Assumptions</div>
                  <ul className="space-y-1">
                    {scenario.assumptions.map(a => (
                      <li key={a} className="text-xs text-muted-foreground/60 flex items-start gap-1.5">
                        <span className={`${scenario.color} mt-0.5`}>·</span>
                        {a}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>

          <div
            className="rounded-lg p-4 text-xs text-muted-foreground leading-relaxed"
            style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.05)" }}
            data-testid="panel-valuation-disclaimer"
          >
            <strong className="text-muted-foreground">Methodology note:</strong> Ranges are based on comparable acquisition data, IP replacement cost estimates, and stage-adjusted multiples. They do not incorporate DCF analysis (no revenue basis exists), external legal counsel opinions, or formal patent valuation methodology. These ranges are for internal planning use only and would require formal independent valuation for binding acquisition discussions.
          </div>
        </CardContent>
      </Card>

      {/* Section 6: Protocol Self-Assessment */}
      <Card style={{ background: "rgba(0,0,0,0.2)", border: "1px solid rgba(45,212,216,0.10)" }}>
        <CardContent className="p-6">
          <SectionHeader
            icon={Brain}
            title="Protocol Self-Assessment"
            subtitle="The Resonance Protocol evaluating its own acquisition value — live demonstration of system capability"
            id="self-assessment"
          />
          <SelfAssessmentPanel />
        </CardContent>
      </Card>
    </div>
  );
}
