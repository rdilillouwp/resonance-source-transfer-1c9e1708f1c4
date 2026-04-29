import { useEffect, useMemo, useState } from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Copy, ExternalLink, ShieldCheck, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { PublicResponseCard } from "@/components/PublicResponseCard";
import { usePublicResponse } from "@/lib/use-public-response";
import { BaselineUnvalidatedWarning } from "@/components/baseline-warning";

type ShareVerifyPayload = {
  verificationId: string;
  runId: string;
  sessionId: number;
  status: string;
  provider: string;
  routeProfile: string;
  createdAt: string;
  userInput: string | null;
  standardOutput: string | null;
  protocolOutput: string | null;
  proof: {
    runId: string;
    integrityScore: number;
    validationResult: string;
    hashChain?: string[];
    rootHash?: string | null;
  };
  certificateHash: string | null;
  reproduceBaseline: {
    provider: string | null;
    model: string | null;
    temperature: number | null;
    max_tokens: number | null;
    input: string | null;
  } | null;
  integrityScore: number;
  validationResult: string;
  phasesCompleted: number;
  phasesInRoute: number;
};

export default function ShareVerifyPage() {
  const params = useParams<{ verificationId: string }>();
  const verificationId = params.verificationId;
  const { toast } = useToast();
  const [reproduceOpen, setReproduceOpen] = useState(false);

  const { data, isLoading, isError, error } = useQuery<ShareVerifyPayload>({
    queryKey: ["/api/public/v", verificationId],
    enabled: !!verificationId,
    retry: false,
  });

  // Task #775: typed PublicResponse fetched alongside the printable share view.
  // Server gates this behind PUBLIC_RESPONSE_V2; absent ⇒ legacy panes only.
  const { data: publicResponseEnvelope } = usePublicResponse(data?.sessionId ?? null);

  // Document title fallback for SPA navigation (server already sets it for first-load).
  useEffect(() => {
    if (data) document.title = `Verified RESONANCE — ${data.runId} | RESONANCE`;
    else document.title = "Verified RESONANCE analysis | RESONANCE";
  }, [data]);

  const copyHash = (label: string, value: string) => {
    navigator.clipboard.writeText(value);
    toast({ title: `${label} copied` });
  };

  const reproduceConfigJson = useMemo(() => {
    if (!data?.reproduceBaseline) return "";
    return JSON.stringify(data.reproduceBaseline, null, 2);
  }, [data]);

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-4xl py-10 space-y-4" data-testid="share-verify-loading">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (isError || !data) {
    const msg = (error instanceof Error ? error.message : "") || "This verification link is private or no longer available.";
    return (
      <div className="container mx-auto max-w-2xl py-16 text-center" data-testid="share-verify-not-found">
        <AlertTriangle className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
        <h1 className="text-2xl font-semibold mb-2">Verification not available</h1>
        <p className="text-muted-foreground mb-6">{msg}</p>
        <Button asChild variant="outline">
          <a href="/">Go home</a>
        </Button>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-5xl py-8 space-y-6" data-testid="share-verify-page">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h1 className="text-2xl font-bold" data-testid="text-run-id">
              {data.runId}
            </h1>
            <Badge variant="secondary" data-testid="badge-status">{data.status}</Badge>
          </div>
          <p className="text-sm text-muted-foreground" data-testid="text-meta">
            {data.provider} · route: {data.routeProfile} · {data.phasesCompleted}/{data.phasesInRoute} phases ·{" "}
            {new Date(data.createdAt).toLocaleString()}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            data-testid="button-copy-link"
            onClick={() => {
              navigator.clipboard.writeText(window.location.href);
              toast({ title: "Link copied" });
            }}
          >
            <Copy className="mr-2 h-4 w-4" /> Copy link
          </Button>
          <Button asChild variant="outline" size="sm" data-testid="link-verify">
            <a href={`/verify?verificationId=${encodeURIComponent(data.verificationId)}`}>
              Verify proof <ExternalLink className="ml-2 h-4 w-4" />
            </a>
          </Button>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Integrity</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <Stat label="Integrity score" value={data.integrityScore.toFixed(2)} testId="stat-integrity" />
          <Stat label="Validation" value={data.validationResult} testId="stat-validation" />
          <Stat label="Phases" value={`${data.phasesCompleted}/${data.phasesInRoute}`} testId="stat-phases" />
          <Stat label="Provider" value={data.provider} testId="stat-provider" />
        </CardContent>
      </Card>

      {data.userInput && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Prompt</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap text-sm" data-testid="text-prompt">{data.userInput}</pre>
          </CardContent>
        </Card>
      )}

      {publicResponseEnvelope?.publicResponse && (
        <div data-testid="section-share-public-response">
          <PublicResponseCard
            response={publicResponseEnvelope.publicResponse}
            artifactDocument={publicResponseEnvelope.artifactDocument ?? null}
          />
        </div>
      )}

      {/* Task #1193 — verification-share baseline separation.
          The verification-share page is a public surface. The protocol
          card is the gate-approved RESONANCE answer; the baseline card
          is raw standardOutput shown only for comparison.
          - The protocol card renders FIRST (DOM order = visual order
            on every viewport because the grid uses default row-major
            placement) so the validated answer is the primary thing a
            viewer reads.
          - The baseline card is de-emphasized (opacity, muted text,
            amber comparison border) and prefixed with the binding
            unvalidated-warning copy so it is never read as a
            competing approved answer.
          - The two-column layout is preserved on md+ for direct
            comparison; on mobile the protocol card stacks on top. */}
      <div className="grid md:grid-cols-2 gap-4">
        <Card className="border-primary/40 shadow-sm" role="region" aria-label="RESONANCE protocol output — validated answer.">
          <CardHeader>
            <CardTitle className="text-base">RESONANCE protocol output (validated answer)</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap text-sm max-h-[420px] overflow-auto" data-testid="text-protocol-output">
              {data.protocolOutput || "(not available)"}
            </pre>
          </CardContent>
        </Card>
        <Card className="opacity-90 border-amber-500/25" role="region" aria-label="Unvalidated model output — comparison only.">
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">Standard AI Response (Baseline) — comparison only</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <BaselineUnvalidatedWarning sourceType={null} variant="compact" />
            <pre className="whitespace-pre-wrap text-sm max-h-[420px] overflow-auto text-muted-foreground" data-testid="text-standard-output">
              {data.standardOutput || "(not available)"}
            </pre>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Certificate &amp; proof</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {data.certificateHash && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Certificate hash:</span>
              <code className="text-xs break-all" data-testid="text-certificate-hash">{data.certificateHash}</code>
              <Button size="sm" variant="ghost" onClick={() => copyHash("Certificate hash", data.certificateHash!)} data-testid="button-copy-cert">
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          )}
          {data.proof.rootHash && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Proof root:</span>
              <code className="text-xs break-all" data-testid="text-proof-root">{data.proof.rootHash}</code>
              <Button size="sm" variant="ghost" onClick={() => copyHash("Proof root", data.proof.rootHash!)} data-testid="button-copy-root">
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {data.reproduceBaseline && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="text-base">Reproduce the baseline (BYOK)</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setReproduceOpen(o => !o)} data-testid="button-toggle-reproduce">
              {reproduceOpen ? "Hide" : "Show config"}
            </Button>
          </CardHeader>
          {reproduceOpen && (
            <CardContent className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                Use your own API key to reproduce the baseline call. We never store your key — paste this config into your
                provider client and you should see a comparable standard answer.
              </p>
              <pre className="bg-muted rounded-md p-3 text-xs overflow-auto" data-testid="text-reproduce-config">
                {reproduceConfigJson}
              </pre>
              <Button
                size="sm"
                variant="outline"
                onClick={() => copyHash("Baseline config", reproduceConfigJson)}
                data-testid="button-copy-reproduce"
              >
                <Copy className="mr-2 h-3 w-3" /> Copy config
              </Button>
            </CardContent>
          )}
        </Card>
      )}

      <p className="text-xs text-muted-foreground text-center">
        This is an immutable, public verification permalink. Run ID {data.runId} · ver {data.verificationId.slice(0, 12)}…
      </p>
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium" data-testid={testId}>{value}</div>
    </div>
  );
}
