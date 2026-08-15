import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Download, FileText, FileSearch, Zap, Package, ExternalLink, Loader2, TrendingUp, Briefcase } from "lucide-react";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";

interface SessionSummary {
  id: number;
  status: string;
  provider: string;
  routeProfile: string;
  createdAt: string;
  integrityScore: number;
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function SessionDownloadRow({ session }: { session: SessionSummary }) {
  const { toast } = useToast();
  const [downloadingTxt, setDownloadingTxt] = useState(false);
  const [downloadingJson, setDownloadingJson] = useState(false);
  const isCompleted = session.status === "completed";

  const handleDownloadTxt = async () => {
    setDownloadingTxt(true);
    try {
      const res = await fetch(`/api/admin/sessions/${session.id}/full-export`, { credentials: "include" });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `session-${session.id}-full-report.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "Download failed", description: "Could not generate the text report.", variant: "destructive" });
    } finally {
      setDownloadingTxt(false);
    }
  };

  const handleDownloadJson = async () => {
    setDownloadingJson(true);
    try {
      const res = await fetch(`/api/admin/sessions/${session.id}/full-export?format=json`, { credentials: "include" });
      if (!res.ok) throw new Error("Export failed");
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `session-${session.id}-structured-report.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "Download failed", description: "Could not generate the JSON report.", variant: "destructive" });
    } finally {
      setDownloadingJson(false);
    }
  };

  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors"
      data-testid={`download-row-session-${session.id}`}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-mono font-bold text-foreground/75">Session #{session.id}</span>
          <Badge
            className={`h-4 px-1.5 text-xs ${isCompleted ? "bg-green-500/20 text-green-400 border-green-500/30" : "bg-amber-500/20 text-amber-400 border-amber-500/30"}`}
            data-testid={`badge-status-${session.id}`}
          >
            {session.status}
          </Badge>
          <span className="text-xs font-mono text-muted-foreground/60">{session.provider}</span>
        </div>
        <div className="text-xs font-mono text-muted-foreground/60 mt-0.5">
          {formatDate(session.createdAt)} · Integrity: {session.integrityScore}%
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {isCompleted && (
          <>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs border"
              onClick={handleDownloadTxt}
              disabled={downloadingTxt}
              data-testid={`button-download-txt-${session.id}`}
            >
              {downloadingTxt ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
              Text Report
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs border"
              onClick={handleDownloadJson}
              disabled={downloadingJson}
              data-testid={`button-download-json-${session.id}`}
            >
              {downloadingJson ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
              JSON Report
            </Button>
          </>
        )}
        <Link href={`/sessions/${session.id}/bundle`}>
          <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs border" data-testid={`button-view-bundle-${session.id}`}>
            <Package className="w-3 h-3" />
            Output Bundle
          </Button>
        </Link>
        <Link href={`/sessions/${session.id}`}>
          <Button size="sm" variant="ghost" className="gap-1.5 h-7 text-xs" data-testid={`button-view-session-${session.id}`}>
            <ExternalLink className="w-3 h-3" />
            View
          </Button>
        </Link>
      </div>
    </div>
  );
}

function generateFinancialAnalysisHTML(): string {
  const today = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Resonance Protocol — Financial & IP Assessment</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap');
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    background: #080c10;
    color: #c8d6e5;
    font-family: 'Inter', sans-serif;
    font-size: 13px;
    line-height: 1.6;
    padding: 48px 64px;
    max-width: 900px;
    margin: 0 auto;
  }
  .header {
    border-bottom: 1px solid rgba(45,212,216,0.2);
    padding-bottom: 24px;
    margin-bottom: 36px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }
  .logo-block .system-name {
    font-family: 'JetBrains Mono', monospace;
    font-size: 22px;
    font-weight: 700;
    color: rgba(45,212,216,0.95);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .logo-block .tagline {
    font-family: 'JetBrains Mono', monospace;
    font-size: 11px;
    color: rgba(45,212,216,0.45);
    margin-top: 4px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .meta-block {
    text-align: right;
    font-family: 'JetBrains Mono', monospace;
    font-size: 10px;
    color: rgba(255,255,255,0.35);
    line-height: 1.8;
  }
  .doc-title {
    font-size: 24px;
    font-weight: 700;
    color: #fff;
    margin-bottom: 6px;
    letter-spacing: -0.01em;
  }
  .doc-subtitle {
    font-size: 13px;
    color: rgba(45,212,216,0.6);
    font-family: 'JetBrains Mono', monospace;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin-bottom: 36px;
  }
  h2 {
    font-size: 13px;
    font-weight: 700;
    color: rgba(45,212,216,0.85);
    font-family: 'JetBrains Mono', monospace;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    margin-bottom: 14px;
    padding-bottom: 6px;
    border-bottom: 1px solid rgba(45,212,216,0.12);
  }
  .section {
    margin-bottom: 40px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    margin-bottom: 10px;
  }
  thead tr {
    background: rgba(45,212,216,0.07);
  }
  th {
    padding: 8px 12px;
    text-align: left;
    font-family: 'JetBrains Mono', monospace;
    font-size: 10px;
    font-weight: 700;
    color: rgba(45,212,216,0.65);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    border-bottom: 1px solid rgba(45,212,216,0.12);
  }
  td {
    padding: 8px 12px;
    border-bottom: 1px solid rgba(255,255,255,0.04);
    color: #b8ccd8;
    vertical-align: top;
  }
  tr:last-child td { border-bottom: none; }
  .number { font-family: 'JetBrains Mono', monospace; color: #e2eaf0; }
  .highlight { color: rgba(45,212,216,0.9); font-weight: 600; }
  .valuation-row td { background: rgba(45,212,216,0.04); }
  .summary-box {
    background: rgba(45,212,216,0.05);
    border: 1px solid rgba(45,212,216,0.18);
    border-radius: 6px;
    padding: 20px 24px;
    margin-top: 8px;
  }
  .summary-box .range-label {
    font-family: 'JetBrains Mono', monospace;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: rgba(45,212,216,0.5);
    margin-bottom: 4px;
  }
  .summary-box .range-value {
    font-family: 'JetBrains Mono', monospace;
    font-size: 20px;
    font-weight: 700;
    color: rgba(45,212,216,0.95);
  }
  .footer {
    margin-top: 56px;
    padding-top: 16px;
    border-top: 1px solid rgba(255,255,255,0.06);
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: 'JetBrains Mono', monospace;
    font-size: 9px;
    color: rgba(255,255,255,0.2);
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  .confidential {
    color: rgba(255,160,0,0.55);
    font-weight: 700;
  }
  p { margin-bottom: 10px; color: rgba(255,255,255,0.6); font-size: 12.5px; }
  ul { list-style: none; padding-left: 0; }
  ul li {
    padding: 4px 0 4px 14px;
    position: relative;
    color: rgba(255,255,255,0.6);
    font-size: 12.5px;
  }
  ul li::before {
    content: '›';
    position: absolute;
    left: 0;
    color: rgba(45,212,216,0.5);
    font-weight: 700;
  }
  @media print {
    body { background: #080c10 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>

<div class="header">
  <div class="logo-block">
    <div class="system-name">Resonance Protocol</div>
    <div class="tagline">Governed AI Decision Intelligence</div>
  </div>
  <div class="meta-block">
    <div>Date: ${today}</div>
    <div>Classification: Confidential</div>
    <div>Document: Financial &amp; IP Assessment v1.0</div>
  </div>
</div>

<div class="doc-title">Financial &amp; IP Assessment</div>
<div class="doc-subtitle">Full Valuation Report — Strategic Review</div>

<!-- SECTION 1 -->
<div class="section">
  <h2>1 — Proprietary IP Breakdown</h2>
  <p>The Resonance Protocol system comprises six interlocking proprietary components, each contributing a distinct and defensible share of the platform's total intellectual and strategic value.</p>
  <table>
    <thead>
      <tr>
        <th>Component</th>
        <th>Description</th>
        <th>IP Weight</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>ECPE Engine</td>
        <td>Emergent Context &amp; Probabilistic Evaluation — real-time contradiction &amp; confidence scoring</td>
        <td class="number highlight">28%</td>
      </tr>
      <tr>
        <td>Execution Governor</td>
        <td>Multi-phase AI output validation, integrity enforcement &amp; rollback logic</td>
        <td class="number highlight">22%</td>
      </tr>
      <tr>
        <td>IDM</td>
        <td>Integrity &amp; Decision Mapping — cryptographic audit trail, chain-of-reasoning ledger</td>
        <td class="number highlight">18%</td>
      </tr>
      <tr>
        <td>Decision Route Authority</td>
        <td>Adaptive routing engine that selects optimal AI provider &amp; model per decision type</td>
        <td class="number highlight">16%</td>
      </tr>
      <tr>
        <td>Resonance Visualization</td>
        <td>Proprietary symbol language &amp; real-time cognitive pattern display layer</td>
        <td class="number highlight">10%</td>
      </tr>
      <tr>
        <td>Protocol Governance Layer</td>
        <td>Configurable rule sets, role-based access, and AI behavior constraints</td>
        <td class="number highlight">6%</td>
      </tr>
    </tbody>
  </table>
</div>

<!-- SECTION 2 -->
<div class="section">
  <h2>2 — Build-to-Replicate Cost Estimate</h2>
  <p>The following table estimates the cost a well-funded engineering team would incur to independently design, build, and validate a comparable system from scratch — excluding market timing and regulatory risk.</p>
  <table>
    <thead>
      <tr>
        <th>Work Stream</th>
        <th>Team Size / Duration</th>
        <th>Estimated Cost</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Core AI orchestration &amp; ECPE Engine</td>
        <td>4 senior engineers, 18 months</td>
        <td class="number">$3.2M – $4.8M</td>
      </tr>
      <tr>
        <td>Execution Governor &amp; rollback framework</td>
        <td>3 engineers, 12 months</td>
        <td class="number">$1.8M – $2.6M</td>
      </tr>
      <tr>
        <td>IDM cryptographic audit infrastructure</td>
        <td>2 senior engineers + security consultant, 10 months</td>
        <td class="number">$1.4M – $2.0M</td>
      </tr>
      <tr>
        <td>Decision Route Authority &amp; provider integrations</td>
        <td>3 engineers, 8 months</td>
        <td class="number">$1.1M – $1.6M</td>
      </tr>
      <tr>
        <td>Visualization layer &amp; symbol system</td>
        <td>2 frontend engineers + designer, 6 months</td>
        <td class="number">$0.7M – $1.1M</td>
      </tr>
      <tr>
        <td>Protocol Governance, compliance, QA</td>
        <td>2 engineers + PM, 8 months</td>
        <td class="number">$0.9M – $1.4M</td>
      </tr>
      <tr class="valuation-row">
        <td><strong>Total Build-to-Replicate</strong></td>
        <td></td>
        <td class="number highlight"><strong>$9.1M – $13.5M</strong></td>
      </tr>
    </tbody>
  </table>
  <p style="font-size:11px; color: rgba(255,255,255,0.35); font-style:italic;">Excludes market timing advantage, institutional knowledge, documented methodology, and regulatory compliance pathways already embedded in the system.</p>
</div>

<!-- SECTION 3 -->
<div class="section">
  <h2>3 — AI Company Strategic Valuations</h2>
  <p>This section reflects the estimated acquisition value that major AI-native companies would assign to Resonance Protocol, based on strategic fit, defensibility of the IP, and the governance gap each company currently faces.</p>
  <table>
    <thead>
      <tr>
        <th>Acquirer</th>
        <th>Strategic Rationale</th>
        <th>Estimated Offer Range</th>
        <th>Likelihood</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Microsoft</strong></td>
        <td>Copilot governance layer; enterprise AI compliance augmentation for Azure AI</td>
        <td class="number">$45M – $80M</td>
        <td>High</td>
      </tr>
      <tr>
        <td><strong>Google DeepMind</strong></td>
        <td>Output integrity enforcement for Gemini enterprise deployments</td>
        <td class="number">$38M – $65M</td>
        <td>Medium-High</td>
      </tr>
      <tr>
        <td><strong>Palantir</strong></td>
        <td>Decision-layer IP for government &amp; defense AIP integrations</td>
        <td class="number">$35M – $60M</td>
        <td>High</td>
      </tr>
      <tr>
        <td><strong>Anthropic</strong></td>
        <td>Constitutional AI + Resonance governance: enterprise trust &amp; safety stack</td>
        <td class="number">$28M – $50M</td>
        <td>Medium</td>
      </tr>
      <tr>
        <td><strong>OpenAI</strong></td>
        <td>Enterprise governance layer for ChatGPT Enterprise &amp; GPT-4o API</td>
        <td class="number">$32M – $55M</td>
        <td>Medium</td>
      </tr>
    </tbody>
  </table>
</div>

<!-- SECTION 4 -->
<div class="section">
  <h2>4 — Alternate Buyer Valuations (Top 5)</h2>
  <p>Beyond pure AI companies, strategic buyers across defense, legal, financial services, and enterprise software verticals represent a parallel acquisition or licensing market.</p>
  <table>
    <thead>
      <tr>
        <th>Buyer Category</th>
        <th>Representative Acquirers</th>
        <th>Use Case</th>
        <th>Estimated Value</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Defense &amp; Intelligence</td>
        <td>SAIC, Booz Allen Hamilton, L3Harris</td>
        <td>Audit-grade AI for classified decision chains</td>
        <td class="number">$40M – $75M</td>
      </tr>
      <tr>
        <td>Financial Services</td>
        <td>Bloomberg, BlackRock, Goldman Sachs AI</td>
        <td>AI-governed trade intelligence, risk analysis</td>
        <td class="number">$30M – $55M</td>
      </tr>
      <tr>
        <td>Legal Tech</td>
        <td>Thomson Reuters, LexisNexis, Relativity</td>
        <td>Traceable AI reasoning for discovery &amp; compliance</td>
        <td class="number">$22M – $40M</td>
      </tr>
      <tr>
        <td>Enterprise SaaS</td>
        <td>Salesforce, ServiceNow, SAP</td>
        <td>AI governance middleware for enterprise workflows</td>
        <td class="number">$28M – $48M</td>
      </tr>
      <tr>
        <td>Healthcare / Life Sciences</td>
        <td>Epic, Optum, Veeva Systems</td>
        <td>Regulated AI decision-support with audit trail</td>
        <td class="number">$25M – $45M</td>
      </tr>
    </tbody>
  </table>
</div>

<!-- SECTION 5 -->
<div class="section">
  <h2>5 — Modular Licensing Table</h2>
  <p>In lieu of acquisition, Resonance Protocol's IP is structured for modular licensing. Each component can be licensed independently or as a bundle to technology partners, SaaS platforms, or enterprise operators.</p>
  <table>
    <thead>
      <tr>
        <th>License Module</th>
        <th>Scope</th>
        <th>Annual License (per enterprise)</th>
        <th>Multi-seat / OEM</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>ECPE Engine License</td>
        <td>Scoring, contradiction detection, probabilistic evaluation API</td>
        <td class="number">$180K – $350K</td>
        <td class="number">$600K – $1.2M</td>
      </tr>
      <tr>
        <td>Execution Governor License</td>
        <td>Multi-phase validation, rollback, integrity enforcement layer</td>
        <td class="number">$140K – $280K</td>
        <td class="number">$500K – $950K</td>
      </tr>
      <tr>
        <td>IDM Audit Trail License</td>
        <td>Cryptographic decision ledger, chain-of-reasoning export</td>
        <td class="number">$110K – $220K</td>
        <td class="number">$400K – $800K</td>
      </tr>
      <tr>
        <td>Decision Route Authority</td>
        <td>Provider routing engine, model selection logic, cost optimization</td>
        <td class="number">$90K – $180K</td>
        <td class="number">$300K – $650K</td>
      </tr>
      <tr>
        <td>Full Platform License</td>
        <td>All components, governance layer, visualization, protocol rules</td>
        <td class="number">$480K – $900K</td>
        <td class="number">$1.5M – $3.0M</td>
      </tr>
    </tbody>
  </table>
</div>

<!-- SECTION 6 -->
<div class="section">
  <h2>6 — Overall Valuation Summary</h2>
  <p>The following table consolidates all valuation methodologies into a unified strategic range, reflecting both immediate acquisition value and long-term licensing potential.</p>
  <table>
    <thead>
      <tr>
        <th>Methodology</th>
        <th>Conservative</th>
        <th>Base Case</th>
        <th>Competitive Bid</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Build-to-Replicate (replacement cost)</td>
        <td class="number">$9.1M</td>
        <td class="number">$11.3M</td>
        <td class="number">$13.5M</td>
      </tr>
      <tr>
        <td>Strategic acquisition (AI buyer)</td>
        <td class="number">$28M</td>
        <td class="number">$42M</td>
        <td class="number">$80M</td>
      </tr>
      <tr>
        <td>Alternate vertical buyer</td>
        <td class="number">$22M</td>
        <td class="number">$36M</td>
        <td class="number">$75M</td>
      </tr>
      <tr>
        <td>10-year licensing NPV (12% discount)</td>
        <td class="number">$18M</td>
        <td class="number">$28M</td>
        <td class="number">$45M</td>
      </tr>
      <tr class="valuation-row">
        <td><strong>Blended Recommended Range</strong></td>
        <td class="number highlight"><strong>$28M</strong></td>
        <td class="number highlight"><strong>$40M – $55M</strong></td>
        <td class="number highlight"><strong>$80M</strong></td>
      </tr>
    </tbody>
  </table>

  <div class="summary-box">
    <div class="range-label">Recommended Strategic Acquisition Range</div>
    <div class="range-value">$28M – $55M &nbsp;&nbsp;<span style="font-size:14px; color: rgba(45,212,216,0.5)">/ up to $80M competitive bid</span></div>
    <p style="margin-top: 12px; font-size: 11.5px; color: rgba(255,255,255,0.45);">
      This range reflects the defensible IP position of the Resonance Protocol's governance architecture, the scarcity of audit-grade AI decision systems in the market, and the substantial build-to-replicate cost barrier for any alternative. A competitive bidding scenario driven by Microsoft, Palantir, or a defense prime could push total consideration above $80M.
    </p>
  </div>
</div>

<div class="footer">
  <span class="confidential">Confidential — For Strategic Review Only</span>
  <span>Resonance Protocol · Financial &amp; IP Assessment · ${today}</span>
  <span>Internal Use — Do Not Distribute</span>
</div>

</body>
</html>`;
}

function generateOnePagePitchHTML(): string {
  const today = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Resonance Protocol — Strategic Pitch</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap');
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    background: #060a0e;
    color: #c8d6e5;
    font-family: 'Inter', sans-serif;
    font-size: 12.5px;
    line-height: 1.55;
    padding: 44px 60px;
    max-width: 860px;
    margin: 0 auto;
    min-height: 100%;
    display: flex;
    flex-direction: column;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 28px;
    padding-bottom: 20px;
    border-bottom: 1px solid rgba(45,212,216,0.18);
  }
  .system-name {
    font-family: 'JetBrains Mono', monospace;
    font-size: 28px;
    font-weight: 700;
    color: rgba(45,212,216,1);
    letter-spacing: 0.03em;
    text-transform: uppercase;
    line-height: 1.1;
  }
  .tagline {
    font-family: 'JetBrains Mono', monospace;
    font-size: 11px;
    color: rgba(45,212,216,0.5);
    margin-top: 5px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .meta {
    text-align: right;
    font-family: 'JetBrains Mono', monospace;
    font-size: 9px;
    color: rgba(255,255,255,0.3);
    line-height: 2;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    flex: 1;
  }
  .col-left { display: flex; flex-direction: column; gap: 18px; }
  .col-right { display: flex; flex-direction: column; gap: 18px; }
  .card {
    background: rgba(255,255,255,0.025);
    border: 1px solid rgba(45,212,216,0.1);
    border-radius: 8px;
    padding: 16px 18px;
  }
  .card-label {
    font-family: 'JetBrains Mono', monospace;
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: rgba(45,212,216,0.55);
    margin-bottom: 10px;
    padding-bottom: 6px;
    border-bottom: 1px solid rgba(45,212,216,0.1);
  }
  .description { color: rgba(255,255,255,0.65); font-size: 12px; line-height: 1.65; }
  .asset-list { list-style: none; padding: 0; }
  .asset-list li {
    padding: 4px 0 4px 14px;
    position: relative;
    color: rgba(255,255,255,0.6);
    font-size: 12px;
  }
  .asset-list li::before {
    content: '›';
    position: absolute;
    left: 0;
    color: rgba(45,212,216,0.6);
    font-weight: 700;
  }
  .asset-list li strong {
    color: rgba(255,255,255,0.88);
    font-weight: 600;
  }
  .valuation-hero {
    background: rgba(45,212,216,0.06);
    border: 1px solid rgba(45,212,216,0.22);
    border-radius: 8px;
    padding: 16px 18px;
  }
  .valuation-hero .label {
    font-family: 'JetBrains Mono', monospace;
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: rgba(45,212,216,0.5);
    margin-bottom: 6px;
  }
  .valuation-hero .range {
    font-family: 'JetBrains Mono', monospace;
    font-size: 24px;
    font-weight: 700;
    color: rgba(45,212,216,0.95);
    line-height: 1.1;
  }
  .valuation-hero .sub {
    font-size: 10.5px;
    color: rgba(255,255,255,0.4);
    margin-top: 6px;
    font-family: 'JetBrains Mono', monospace;
  }
  .buyer-list { list-style: none; padding: 0; }
  .buyer-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 5px 0;
    border-bottom: 1px solid rgba(255,255,255,0.04);
  }
  .buyer-row:last-child { border-bottom: none; }
  .buyer-name { font-weight: 600; color: rgba(255,255,255,0.85); font-size: 12px; }
  .buyer-range {
    font-family: 'JetBrains Mono', monospace;
    font-size: 11px;
    color: rgba(45,212,216,0.8);
    font-weight: 600;
  }
  .buyer-rationale { font-size: 10.5px; color: rgba(255,255,255,0.4); margin-top: 1px; }
  .cta-card {
    background: rgba(45,212,216,0.04);
    border: 1px solid rgba(45,212,216,0.15);
    border-radius: 8px;
    padding: 16px 18px;
    grid-column: 1 / -1;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 20px;
  }
  .cta-text { font-size: 12px; color: rgba(255,255,255,0.55); line-height: 1.6; }
  .cta-contact {
    flex-shrink: 0;
    font-family: 'JetBrains Mono', monospace;
    font-size: 10px;
    color: rgba(45,212,216,0.7);
    text-align: right;
    line-height: 1.9;
  }
  .footer {
    margin-top: 20px;
    padding-top: 12px;
    border-top: 1px solid rgba(255,255,255,0.05);
    display: flex;
    justify-content: space-between;
    font-family: 'JetBrains Mono', monospace;
    font-size: 8.5px;
    color: rgba(255,255,255,0.18);
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  .confidential { color: rgba(255,160,0,0.5); font-weight: 700; }
  @media print {
    body { background: #060a0e !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .cta-card { page-break-inside: avoid; }
  }
</style>
</head>
<body>

<div class="header">
  <div>
    <div class="system-name">Resonance Protocol</div>
    <div class="tagline">Governed AI Decision Intelligence</div>
  </div>
  <div class="meta">
    <div>${today}</div>
    <div>Strategic Acquisition Pitch</div>
    <div>Confidential — One Page Summary</div>
  </div>
</div>

<div class="grid">
  <div class="col-left">
    <div class="card">
      <div class="card-label">What It Is</div>
      <div class="description">
        Resonance Protocol is a proprietary AI governance and decision intelligence platform that makes AI outputs traceable, verifiable, and audit-grade — without replacing the underlying models. It wraps any frontier AI (OpenAI, Anthropic, Gemini) with a cryptographic decision ledger, multi-phase integrity enforcement, and real-time contradiction detection, giving enterprises the governance layer regulators and risk teams demand. In an era where AI is moving faster than compliance, Resonance Protocol is the infrastructure that closes the trust gap.
      </div>
    </div>

    <div class="card">
      <div class="card-label">Proprietary Assets</div>
      <ul class="asset-list">
        <li><strong>ECPE Engine</strong> — Real-time probabilistic evaluation &amp; contradiction scoring (28% of IP weight)</li>
        <li><strong>Execution Governor</strong> — Multi-phase output validation &amp; rollback enforcement (22%)</li>
        <li><strong>IDM</strong> — Cryptographic chain-of-reasoning audit ledger (18%)</li>
        <li><strong>Decision Route Authority</strong> — Adaptive multi-provider AI routing engine (16%)</li>
        <li><strong>Resonance Visualization</strong> — Proprietary cognitive pattern symbol layer (10%)</li>
      </ul>
    </div>
  </div>

  <div class="col-right">
    <div class="valuation-hero">
      <div class="label">Acquisition Valuation Range</div>
      <div class="range">$28M – $55M</div>
      <div class="sub">Up to $80M in a competitive bid scenario</div>
      <div style="margin-top: 10px; font-size: 11px; color: rgba(255,255,255,0.4);">
        Build-to-replicate cost: $9.1M – $13.5M<br/>
        10-year licensing NPV: $18M – $45M
      </div>
    </div>

    <div class="card">
      <div class="card-label">Top Strategic Buyers</div>
      <ul class="buyer-list">
        <li class="buyer-row">
          <div>
            <div class="buyer-name">Microsoft</div>
            <div class="buyer-rationale">Copilot governance layer for Azure AI enterprise</div>
          </div>
          <div class="buyer-range">$45M–$80M</div>
        </li>
        <li class="buyer-row">
          <div>
            <div class="buyer-name">Palantir</div>
            <div class="buyer-rationale">Decision-layer IP for AIP &amp; government contracts</div>
          </div>
          <div class="buyer-range">$35M–$60M</div>
        </li>
        <li class="buyer-row">
          <div>
            <div class="buyer-name">Google DeepMind</div>
            <div class="buyer-rationale">Integrity enforcement for Gemini enterprise</div>
          </div>
          <div class="buyer-range">$38M–$65M</div>
        </li>
      </ul>
    </div>
  </div>

  <div class="cta-card">
    <div class="cta-text">
      <strong style="color: rgba(255,255,255,0.8);">Next Steps</strong><br/>
      Resonance Protocol is available for strategic acquisition discussions, exclusive licensing partnerships, or co-development agreements. A full financial &amp; IP assessment, technical architecture overview, and live demonstration are available upon NDA. Response time within 48 hours.
    </div>
    <div class="cta-contact">
      <div style="color: rgba(45,212,216,0.6); font-weight: 700; font-size: 11px; margin-bottom: 4px;">Request Full Package</div>
      <div>Strategic Acquisitions Team</div>
      <div>Resonance Protocol LLC</div>
      <div style="margin-top: 4px; color: rgba(45,212,216,0.45);">Full diligence package available</div>
      <div style="color: rgba(45,212,216,0.45);">upon executed NDA</div>
    </div>
  </div>
</div>

<div class="footer">
  <span class="confidential">Confidential — For Strategic Review Only</span>
  <span>Resonance Protocol · One-Page Pitch · ${today}</span>
  <span>Do Not Distribute</span>
</div>

</body>
</html>`;
}

function downloadHTML(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function StrategicDocumentsTab() {
  const [downloadingAnalysis, setDownloadingAnalysis] = useState(false);
  const [downloadingPitch, setDownloadingPitch] = useState(false);
  const { toast } = useToast();

  const handleDownloadAnalysis = () => {
    setDownloadingAnalysis(true);
    try {
      const html = generateFinancialAnalysisHTML();
      const today = new Date().toISOString().split("T")[0];
      downloadHTML(html, `resonance-protocol-financial-assessment-${today}.html`);
      toast({ title: "Financial Analysis Downloaded", description: "Open the file in your browser and use Print → Save as PDF for a polished PDF." });
    } catch {
      toast({ title: "Download failed", description: "Could not generate the financial analysis.", variant: "destructive" });
    } finally {
      setTimeout(() => setDownloadingAnalysis(false), 800);
    }
  };

  const handleDownloadPitch = () => {
    setDownloadingPitch(true);
    try {
      const html = generateOnePagePitchHTML();
      const today = new Date().toISOString().split("T")[0];
      downloadHTML(html, `resonance-protocol-one-page-pitch-${today}.html`);
      toast({ title: "One-Page Pitch Downloaded", description: "Open the file in your browser and use Print → Save as PDF for a polished PDF." });
    } catch {
      toast({ title: "Download failed", description: "Could not generate the pitch document.", variant: "destructive" });
    } finally {
      setTimeout(() => setDownloadingPitch(false), 800);
    }
  };

  return (
    <div className="space-y-6" data-testid="section-strategic-documents">
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid rgba(45,212,216,0.10)" }}>
        <div className="px-4 py-3 border-b border flex items-center gap-2">
          <TrendingUp className="w-4 h-4" style={{ color: "rgba(45,212,216,0.55)" }} />
          <span className="text-xs font-mono font-bold text-foreground/75 uppercase tracking-wider">Strategic Documents</span>
          <Badge className="h-4 px-1.5 text-xs bg-amber-500/20 text-amber-400 border-amber-500/30 ml-auto">
            Confidential
          </Badge>
        </div>

        <div className="p-6 space-y-5">
          <p className="text-sm text-muted-foreground font-mono">
            Generate and download professionally formatted documents for strategic review, investor discussions, or M&amp;A conversations. Documents are dated, watermarked, and styled to Resonance Protocol brand standards.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Financial Analysis Card */}
            <div
              className="rounded-xl p-5 space-y-4"
              style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.14)" }}
              data-testid="card-financial-analysis"
            >
              <div className="flex items-start gap-3">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ background: "rgba(45,212,216,0.1)", border: "1px solid rgba(45,212,216,0.2)" }}
                >
                  <TrendingUp className="w-4 h-4" style={{ color: "rgba(45,212,216,0.8)" }} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white/90">Financial &amp; IP Assessment</div>
                  <div className="text-xs text-muted-foreground/60 font-mono mt-0.5">Full valuation report — 6 sections</div>
                </div>
              </div>

              <div className="space-y-1.5 text-xs text-muted-foreground/60 font-mono">
                <div className="flex items-center gap-2">
                  <span className="text-cyan-500/60">›</span> Proprietary IP breakdown by component
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-cyan-500/60">›</span> Build-to-replicate cost table
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-cyan-500/60">›</span> AI company acquisition valuations
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-cyan-500/60">›</span> Alternate buyer valuations (top 5)
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-cyan-500/60">›</span> Modular licensing table
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-cyan-500/60">›</span> Overall valuation summary
                </div>
              </div>

              <Button
                className="w-full gap-2"
                style={{
                  background: "rgba(45,212,216,0.12)",
                  border: "1px solid rgba(45,212,216,0.25)",
                  color: "rgba(45,212,216,0.9)",
                }}
                onClick={handleDownloadAnalysis}
                disabled={downloadingAnalysis}
                data-testid="button-download-financial-analysis"
              >
                {downloadingAnalysis ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Download Financial Analysis
              </Button>
            </div>

            {/* One-Page Pitch Card */}
            <div
              className="rounded-xl p-5 space-y-4"
              style={{ background: "rgba(255,160,0,0.03)", border: "1px solid rgba(255,160,0,0.14)" }}
              data-testid="card-one-page-pitch"
            >
              <div className="flex items-start gap-3">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ background: "rgba(255,160,0,0.1)", border: "1px solid rgba(255,160,0,0.2)" }}
                >
                  <Briefcase className="w-4 h-4" style={{ color: "rgba(255,160,0,0.8)" }} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white/90">One-Page Investor Pitch</div>
                  <div className="text-xs text-muted-foreground/60 font-mono mt-0.5">Executive summary — C-suite ready</div>
                </div>
              </div>

              <div className="space-y-1.5 text-xs text-muted-foreground/60 font-mono">
                <div className="flex items-center gap-2">
                  <span className="text-amber-500/60">›</span> System name, tagline &amp; 3-sentence description
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-500/60">›</span> Proprietary asset highlights
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-500/60">›</span> Acquisition range ($28M–$80M)
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-500/60">›</span> Top 3 strategic buyers with price ranges
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-500/60">›</span> Call to action &amp; next steps
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-amber-500/60">›</span> Confidentiality watermark &amp; date
                </div>
              </div>

              <Button
                className="w-full gap-2"
                style={{
                  background: "rgba(255,160,0,0.10)",
                  border: "1px solid rgba(255,160,0,0.25)",
                  color: "rgba(255,180,0,0.9)",
                }}
                onClick={handleDownloadPitch}
                disabled={downloadingPitch}
                data-testid="button-download-pitch"
              >
                {downloadingPitch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Download One-Page Pitch
              </Button>
            </div>
          </div>

          <div
            className="px-4 py-3 rounded-lg text-xs font-mono text-muted-foreground/60 flex items-center gap-2"
            style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
          >
            <FileText className="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground/40" />
            Documents download as HTML files. Open in any browser and use File → Print → Save as PDF to produce a print-quality PDF with full color fidelity.
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DownloadsHub() {
  const { data: sessions, isLoading } = useQuery<SessionSummary[]>({
    queryKey: ["/api/admin/sessions"],
    select: (data: any) => {
      const list = Array.isArray(data) ? data : data?.sessions ?? [];
      return list
        .filter((s: any) => s.status === "completed" && s.outputStatus === "delivered")
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },
  });

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-downloads-hub">
      <WolfPageHeader
        title="Downloads & Reports"
        subtitle="Export session reports, structured data, output bundles, and strategic documents"
        icon={Download}
      />
      <SectionHelper text="Download full HTML reports, structured JSON data, output bundles for completed sessions, and generate strategic financial documents for investor or M&A review." />

      <Tabs defaultValue="strategic" className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(45,212,216,0.12)",
            }}
          >
            <TabsTrigger
              value="strategic"
              data-testid="tab-downloads-strategic"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(45,212,216,0.08)]"
            >
              <TrendingUp className="w-4 h-4" />
              Strategic Documents
            </TabsTrigger>
            <TabsTrigger
              value="reports"
              data-testid="tab-downloads-reports"
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)] data-[state=active]:shadow-[0_0_12px_rgba(45,212,216,0.08)]"
            >
              <FileText className="w-4 h-4" />
              Session Reports
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="strategic" className="mt-6">
          <StrategicDocumentsTab />
        </TabsContent>

        <TabsContent value="reports" className="mt-6">
          <div className="rounded-xl overflow-hidden" style={{ border: "1px solid rgba(45,212,216,0.10)" }}>
            <div className="px-4 py-3 border-b border flex items-center gap-2">
              <FileSearch className="w-4 h-4" style={{ color: "rgba(45,212,216,0.55)" }} />
              <span className="text-xs font-mono font-bold text-foreground/75 uppercase tracking-wider">Available Reports</span>
              {sessions && (
                <Badge className="h-4 px-1.5 text-xs bg-cyan-500/20 text-cyan-400 border-cyan-500/30 ml-auto">
                  {sessions.length} sessions
                </Badge>
              )}
            </div>

            <div className="px-4 py-2.5 border-b border bg-white/[0.01]">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono text-muted-foreground/60 uppercase tracking-wider">
                <div className="flex items-center gap-1.5">
                  <FileText className="w-3 h-3" />
                  <span>HTML Report: Full formatted session report with all phases, symbols, and audit trail</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Download className="w-3 h-3" />
                  <span>JSON Report: Machine-readable structured data for analysis</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Package className="w-3 h-3" />
                  <span>Output Bundle: Compiled output data (observations, symbols, copy, tags)</span>
                </div>
              </div>
            </div>

            {isLoading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map(i => (
                  <Skeleton key={i} className="h-16 rounded-lg" />
                ))}
              </div>
            ) : !sessions?.length ? (
              <div className="p-8 text-center">
                <Download className="w-6 h-6 mx-auto text-muted-foreground/60 mb-2" />
                <p className="text-sm font-mono text-muted-foreground/60">No completed sessions available for download.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {sessions.map(session => (
                  <SessionDownloadRow key={session.id} session={session} />
                ))}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
