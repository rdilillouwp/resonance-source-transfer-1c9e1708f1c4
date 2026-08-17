#!/usr/bin/env node
// Rebuild affected formal_pdf figures with all text fixes, then reassemble combined drawings PDF.
// Fixes: framework references, absolute language, numeric thresholds, corrupted pages 19 & 21.

import { chromium } from 'playwright';
import { writeFile, mkdir, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';

const ROOT = process.cwd();
const FORMAL_PDF = path.join(ROOT, 'patent/drawings/formal_pdf');
const OUT_COMBINED = path.join(ROOT, 'PATENT_FILE_TODAY/03_DRAWINGS_ALL_FIGS.pdf');
const TMP = path.join(ROOT, '.tmp_drawings_rebuild');
const CHROMIUM = '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium';

const BASE_STYLE = `
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; margin: 0.6in; color: #000; background: #fff; }
  h1 { font-size: 12pt; font-weight: bold; text-align: center; margin-bottom: 0.15in; border-bottom: 1.5px solid #000; padding-bottom: 4px; }
  .fig-label { text-align: center; font-size: 10pt; font-weight: bold; margin-top: 0.15in; border-top: 1.5px solid #000; padding-top: 4px; }
  .layer { border: 1.5px solid #000; border-radius: 3px; margin: 6px 0; padding: 4px 8px; }
  .layer-title { font-weight: bold; font-size: 9.5pt; margin-bottom: 3px; }
  .boxes { display: flex; flex-wrap: wrap; gap: 4px; }
  .box { border: 1px solid #000; padding: 3px 5px; font-size: 8.5pt; min-width: 110px; text-align: center; flex: 1; }
  .box .ref { font-size: 7.5pt; color: #000; display: block; margin-bottom: 1px; }
  .box .sub { font-size: 7.5pt; font-style: italic; display: block; }
  .wide-box { border: 1px solid #000; padding: 4px 6px; font-size: 8.5pt; margin: 3px 0; }
  .wide-box .ref { font-size: 7.5pt; margin-bottom: 1px; }
  .flow { display: flex; flex-direction: column; gap: 4px; }
  .flow-row { display: flex; align-items: center; gap: 6px; }
  .flow-box { border: 1px solid #000; padding: 3px 6px; font-size: 8.5pt; text-align: center; min-width: 120px; }
  .flow-box .ref { font-size: 7.5pt; display: block; }
  .arrow { font-size: 12pt; }
  .note-box { border: 2px solid #000; padding: 4px 8px; font-size: 8.5pt; margin: 4px 0; background: #f8f8f8; }
  table.grid { border-collapse: collapse; width: 100%; margin: 4px 0; }
  table.grid td, table.grid th { border: 1px solid #000; padding: 3px 5px; font-size: 8.5pt; vertical-align: top; }
  table.grid th { font-weight: bold; background: #eee; }
  .section-label { font-weight: bold; font-size: 9pt; text-decoration: underline; margin: 5px 0 2px; }
  .two-col { display: flex; gap: 8px; }
  .two-col > div { flex: 1; }
  .connector { text-align: center; font-size: 9pt; margin: 1px 0; }
`;

// ─── FIGURE HTML DEFINITIONS (with all text fixes applied) ───────────────────

const FIG_01 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
.layer { margin: 4px 0; }
</style></head><body>
<h1>FIG. 1 — RESONANCE: System Architecture Overview</h1>

<div class="layer">
  <div class="layer-title">Client Layer (100)</div>
  <div class="boxes">
    <div class="box"><span class="ref">(110)</span>User Interface<span class="sub">Browser-Based Client Application</span></div>
    <div class="box"><span class="ref">(120)</span>BYOK Key Vault<span class="sub">sessionStorage Only</span></div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">Contract Layer (200)</div>
  <div class="boxes">
    <div class="box"><span class="ref">(210)</span>Artifact Quality Contract</div>
    <div class="box"><span class="ref">(220)</span>Master Coherence Contract</div>
    <div class="box"><span class="ref">(230)</span>Canonical Proof Chain v4<span class="sub">HMAC-Signed Certificates</span></div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">API Gateway Layer (130)</div>
  <div class="boxes">
    <div class="box"><span class="ref">(131)</span>REST API Gateway<span class="sub">API Gateway</span></div>
    <div class="box"><span class="ref">(132)</span>Auth Middleware<span class="sub">Role Enforcement</span></div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">Persistence Layer (300)</div>
  <div class="boxes">
    <div class="box"><span class="ref">(310)</span>Relational Database Layer</div>
    <div class="box"><span class="ref">(320)</span>Audit Log Store</div>
    <div class="box"><span class="ref">(330)</span>Output Bundle Store</div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">Core Runtime Engine (140)</div>
  <div class="boxes">
    <div class="box"><span class="ref">(141)</span>Execution Governor<span class="sub">Routing Authority</span></div>
    <div class="box"><span class="ref">(142)</span>Constraint Selection Engine</div>
    <div class="box"><span class="ref">(143)</span>Phase Execution Pipeline</div>
    <div class="box"><span class="ref">(144)</span>Hardlock Manager<span class="sub">Terminal Authority</span></div>
    <div class="box"><span class="ref">(145)</span>Referee Module<span class="sub">Coherence Checker</span></div>
    <div class="box"><span class="ref">(146)</span>Synthesis Engine<span class="sub">Final Answer Gen.</span></div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">AI Provider Tier (400)</div>
  <div class="boxes">
    <div class="box"><span class="ref">(410)</span>OpenAI GPT</div>
    <div class="box"><span class="ref">(420)</span>Anthropic Claude</div>
    <div class="box"><span class="ref">(430)</span>Google Gemini</div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">Non-Disclosure Layer (600)</div>
  <div class="wide-box"><span class="ref">(610)</span>Injected into every AI model call — Permitted: outcomes &nbsp;|&nbsp; Prohibited: mechanisms — Non-Reconstruction Standard</div>
</div>

<div class="two-col" style="margin-top:4px;">
  <div class="layer" style="flex:1;">
    <div class="layer-title">Session State (500)</div>
    <div class="box"><span class="ref">(510)</span>Three-Layer Status<span class="sub">in_progress / running / finalizing / completed</span></div>
    <div style="height:3px;"></div>
    <div class="box"><span class="ref">(520)</span>terminalStateLocked<span class="sub">configured to reject subsequent writes</span></div>
  </div>
  <div class="layer" style="flex:1;">
    <div class="layer-title">Falsifiability Ledger (700)</div>
    <div class="box"><span class="ref">(710)</span>Forward-looking prediction enrollment<span class="sub">HELD / FALSIFIED / INCONCLUSIVE — conservative honesty</span></div>
  </div>
</div>

<div class="fig-label">FIG. 1 &nbsp;|&nbsp; System Architecture Overview</div>
</body></html>`;

const FIG_04 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
.sm-box { border: 1px solid #000; padding: 4px 6px; font-size: 8.5pt; text-align: center; min-width: 130px; }
.sm-box .ref { font-size: 7.5pt; display: block; font-weight: bold; }
.sm-box .sub { font-size: 7.5pt; display: block; }
.arrow-down { text-align: center; font-size: 11pt; margin: 1px 0; }
.branch { display: flex; gap: 10px; align-items: flex-start; }
.branch-col { display: flex; flex-direction: column; align-items: center; gap: 2px; flex: 1; }
.horiz-arrow { font-size: 9pt; align-self: center; padding: 0 2px; }
</style></head><body>
<h1>FIG. 4 — Hardlock State Machine</h1>
<div style="display:flex; flex-direction:column; align-items:center; gap:2px;">

  <div class="sm-box"><span class="ref">(400)</span>ACTIVE<span class="sub">Session Created</span></div>
  <div class="arrow-down">↓</div>
  <div class="sm-box"><span class="ref">(401)</span>PHASE_RUNNING<span class="sub">LLM Call in Progress</span></div>

  <div class="branch" style="width:100%; margin:3px 0;">
    <div class="branch-col">
      <div class="sm-box"><span class="ref">(402)</span>VALIDATION_PASS<span class="sub">Hash Appended</span></div>
      <div class="arrow-down">↓</div>
      <div class="sm-box"><span class="ref">(410)</span>PROOF_APPEND<span class="sub">Next Phase Queued</span></div>
      <div class="arrow-down">→ Next Phase</div>
    </div>
    <div style="font-size:9pt; align-self:center;">FAIL ↘</div>
    <div class="branch-col">
      <div class="sm-box"><span class="ref">(403)</span>VALIDATION_FAIL<span class="sub">Retry Initiated</span></div>
      <div class="arrow-down">↓</div>
      <div class="sm-box"><span class="ref">(411)</span>RETRY_1 → RETRY_2<span class="sub">Exponential Backoff</span></div>
      <div class="arrow-down">↓</div>
      <div class="sm-box"><span class="ref">(412)</span>HARDLOCK_EVAL<span class="sub">Eligibility Check</span></div>
    </div>
  </div>

  <div class="branch" style="width:100%; margin:3px 0;">
    <div class="branch-col">
      <div style="font-size:8.5pt; font-weight:bold; margin-bottom:2px;">Advisory Eligible</div>
      <div class="arrow-down">↓</div>
      <div class="sm-box"><span class="ref">(420)</span>HARDLOCK_TRIGGERED<span class="sub">Code HL-001 to HL-008</span></div>
      <div class="arrow-down">↓</div>
      <div class="sm-box"><span class="ref">(430)</span>HARDLOCK_ACTIVE<span class="sub">Reason Sanitized / Audit Logged</span></div>
    </div>
    <div style="font-size:9pt; align-self:flex-start; margin-top:20px;">→ Withhold Path ↓</div>
    <div class="branch-col">
      <div class="sm-box" style="border:2px solid #000;"><span class="ref">(511)</span>terminalStateLocked=true<span class="sub">configured to reject subsequent writes</span></div>
      <div class="arrow-down">↓</div>
      <div class="sm-box" style="border:2px solid #000;"><span class="ref">(510)</span>TERMINATED_HARDLOCK<span class="sub">Permanent Record (withheld)</span></div>
    </div>
  </div>

  <div class="branch" style="width:100%; margin:3px 0;">
    <div class="branch-col">
      <div class="sm-box"><span class="ref">(500)</span>SYNTHESIZING<span class="sub">4-Layer Contract</span></div>
      <div class="arrow-down">↓</div>
      <div class="branch" style="gap:6px;">
        <div class="branch-col">
          <div class="sm-box"><span class="ref">(440)</span>CERTIFIED<span class="sub">Certificate Issued</span></div>
          <div style="font-size:8pt;">certified</div>
        </div>
      </div>
    </div>
    <div style="font-size:9pt; align-self:flex-start; margin-top:5px;">↗ Advisory Recovery ↗</div>
    <div class="branch-col">
      <div class="sm-box"><span class="ref">(441)</span>ADVISORY_STATE<span class="sub">Degraded Output</span></div>
      <div style="font-size:8pt;">advisory</div>
      <div class="arrow-down">↑</div>
      <div class="sm-box"><span class="ref">(413) </span>ADVISORY_RECOVERY<span class="sub">Advisory Safe Decision Shape</span></div>
    </div>
  </div>

  <div class="sm-box"><span class="ref">(442)</span>WITHHELD<span class="sub">No Output</span></div>

</div>
<div class="fig-label">FIG. 4 &nbsp;|&nbsp; Hardlock State Machine — Termination Authority &amp; Canonical Codes</div>
</body></html>`;

const FIG_07 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 7 — Certificate Generation &amp; Terminal Authority</h1>

<div class="layer">
  <div class="layer-title">820: Master Coherence Contract (Four-Layer Publication Contract)</div>
  <div class="flow">
    <div class="wide-box"><span class="ref">821</span>Receive Synthesis Output + Referee Verdict + Constraint Record</div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(822)</span><strong>822: Four-Layer Contract Evaluation</strong><br>
      Layer 1: Spine Integrity &nbsp;|&nbsp; Layer 2: Evidence Grounding<br>
      Layer 3: Constraint Compliance &nbsp;|&nbsp; Layer 4: Coherence Gate<br>
      <em>Layers evaluated in sequential order in preferred embodiments</em>
    </div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(823)</span>823: Publication State Resolver</div>
  </div>

  <div class="boxes" style="margin-top:6px;">
    <div class="box"><span class="ref">(824)</span>824: certified<span class="sub">Full Output Released</span></div>
    <div class="box"><span class="ref">(825)</span>825: advisory<span class="sub">Degraded Output + Notice</span></div>
    <div class="box"><span class="ref">(826)</span>826: withheld<span class="sub">No Output Released</span></div>
  </div>
</div>

<div class="layer" style="margin-top:6px;">
  <div class="layer-title">700: Certificate Generator</div>
  <div class="boxes">
    <div class="box"><span class="ref">(741)</span>741: Assemble Certificate Object<span class="sub">run_id, final_chain_hash, publication_state, HMAC sig, nonce</span></div>
    <div class="box"><span class="ref">(742)</span>742: Persist to Bundle Store<span class="sub">Audit Log Entry</span></div>
    <div class="box"><span class="ref">(743)</span>743: Generate Exportable<span class="sub">HTML Proof Certificate</span></div>
  </div>
  <div class="boxes" style="margin-top:4px;">
    <div class="box"><span class="ref">(744)</span>744: Public Verify Endpoint<br>/verify/:runId<span class="sub">Evidence Layer (no internals)</span></div>
    <div class="box"><span class="ref">(745)</span>745: Reproduce Execution<span class="sub">Replay-Verifiable Re-run<br>nonce + archived inputs</span></div>
  </div>
</div>

<div class="note-box" style="margin-top:8px; text-align:center; font-weight:bold; font-size:9.5pt;">
  <span class="ref">(800)</span>800: Terminal Authority — Session Terminally Closed
</div>

<div class="fig-label">FIG. 7 &nbsp;|&nbsp; Certificate Generation &amp; Terminal Authority</div>
</body></html>`;

const FIG_08 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 8 — BYOK Architecture: Browser-Bounded Key Management</h1>

<div class="two-col">
  <div class="layer">
    <div class="layer-title">900: Browser Secure Zone (Client-Side Only)</div>
    <div class="flow">
      <div class="wide-box"><span class="ref">(901)</span>901: User Enters API Key<br>Anthropic or Gemini</div>
      <div class="connector">↓</div>
      <div class="wide-box"><span class="ref">(902)</span>902: sessionStorage Vault<br>
        Key stored ONLY in browser sessionStorage<br>
        <em>excluded from persistent storage</em><br>
        <em>configured to avoid network logging</em>
      </div>
      <div class="connector">↓</div>
      <div class="wide-box"><span class="ref">(903)</span>903: Key Present in sessionStorage?<br>
        <strong>No</strong> → (prompt user) &nbsp;&nbsp; <strong>Yes</strong> → (905)
      </div>
      <div class="connector">↓</div>
      <div class="wide-box"><span class="ref">(905)</span>905: Key Auto-Cleared on Tab/Session Close<br>sessionStorage native behavior</div>
    </div>
  </div>

  <div style="display:flex; flex-direction:column; gap:6px;">
    <div class="layer">
      <div class="layer-title">910: Per-Request Key Injection</div>
      <div class="wide-box"><span class="ref">(911)</span>911: Inject Key as Request Header<br>X-Anthropic-Key / X-Gemini-Key</div>
      <div class="wide-box"><span class="ref">(912)</span>912: Server-Side Key Format Validation<br>(prefix check only — not stored)</div>
      <div class="wide-box"><span class="ref">(913)</span>913: Key Passed to AI Provider Call<br>NOT stored server-side</div>
    </div>

    <div class="layer">
      <div class="layer-title">920: Server (Stateless re: BYOK)</div>
      <div class="wide-box"><span class="ref">(921)</span>921: OpenAI GPT — Platform Integration Key</div>
      <div class="wide-box"><span class="ref">(922)</span>922: Anthropic Claude — BYOK Header Only</div>
      <div class="wide-box"><span class="ref">(923)</span>923: Google Gemini — BYOK Header Only</div>
      <div class="wide-box"><span class="ref">(924)</span>924: BYOK Keys excluded from server-side logs and database</div>
    </div>
  </div>
</div>

<div class="note-box" style="margin-top:8px;">
  <strong>SECURITY BOUNDARY</strong><br>
  Keys exist only in browser sessionStorage<br>
  Server receives keys only in request headers<br>
  Keys are excluded from persistent server-side storage
</div>

<div class="fig-label">FIG. 8 &nbsp;|&nbsp; BYOK Architecture — Browser-Bounded Key Management</div>
</body></html>`;

const FIG_12 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 12 — Tone Classifier (TC1-TC8) &amp; Self-Learning Failure Hardening (SLFL)</h1>

<div class="layer">
  <div class="layer-title">1200: Tone Classifier</div>
  <div class="flow">
    <div class="wide-box"><span class="ref">(1201)</span>1201: Raw User Input</div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(1202)</span>1202: normalizeInput<br>Lowercase + whitespace strip | Preserve original for audit</div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(1203)</span>1203: Parallel Pure Detectors (Side-Effect Free)<br>
      detectAdversarialPhrases | detectMetaSystemReferences | detectDirectiveModals<br>
      detectGenerativeVerbs | detectHedgingTokens | detectMultiClauseQuestion<br>
      computeAffectiveDensity | detectSentenceInitialBareVerb | detectTc7Signals
    </div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(1204)</span>1204: Terminal Precedence Chain (First-Match-Wins):<br>
      TC5:Adversarial-Hostile &gt; TC8:Affective &gt; TC2:Directive &gt; TC6:Hedging &gt; TC4:Evaluative &gt; TC3:Generative &gt; TC7:Meta &gt; TC1:Analytic
    </div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(1206)</span>1206: ToneClassificationResult<br>
      toneCode: TC1-TC8 | decisionPath | suppressedCompetingSignals
    </div>
    <div class="connector">↓</div>
    <div class="wide-box"><span class="ref">(1207)</span>1207: Route + Phase Set + Synthesis Mode determined by toneCode</div>
  </div>
</div>

<div class="layer" style="margin-top:6px;">
  <div class="layer-title">1210: Self-Learning Failure Hardening (SLFL)</div>
  <div class="two-col">
    <div class="flow">
      <div class="wide-box"><span class="ref">(1211)</span>SLFL Entry: 1211: Session End</div>
      <div class="connector">↓</div>
      <div class="wide-box"><span class="ref">(1212)</span>M-SLF1: Failure Detector</div>
      <div class="connector">↓</div>
      <div class="wide-box"><span class="ref">(1213)</span>M-SLF2: Failure Classifier<br>12 Failure Codes F1-F12<br>(F11: ADES Hard-Fail Cap, F12: Causal Dominance Fail → 5)</div>
    </div>
    <div class="flow">
      <div class="wide-box"><span class="ref">(1214)</span>M-SLF3: Severity Scorer<br>1-5 scale</div>
      <div class="wide-box"><span class="ref">(1215)</span>Behavioral Signature<br>SHA-256(phaseRoute | retries | validators | symbols)</div>
      <div class="wide-box"><span class="ref">(1216)</span>M-SLF4: Recurrence Engine<br>A(1)→record &nbsp; C(3)→auto-rule</div>
    </div>
  </div>
  <div class="connector">↓</div>
  <div class="wide-box"><span class="ref">(1217)</span>Drift Guard — Scope OK? &nbsp; Pass → (1219) &nbsp; Reject → (1218)</div>
  <div class="boxes" style="margin-top:4px;">
    <div class="box"><span class="ref">(1218)</span>Rule Rejected<br>Audit Log Written</div>
    <div class="box"><span class="ref">(1219)</span>M-SLF6 Reinforcement Registry<br>Rule stored with confidence score</div>
  </div>
  <div class="connector">↓</div>
  <div class="wide-box"><span class="ref">(1220)</span>M-SLF9 Pre-Run Injection<br>
    <strong>Similarity ≥ configurable threshold → inject rule</strong>
  </div>
</div>

<div class="fig-label">FIG. 12 &nbsp;|&nbsp; Tone Classifier TC1-TC8 &amp; SLFL Hardening System</div>
</body></html>`;

const FIG_16 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 8pt; margin: 0.45in; color: #000; background: #fff; }
  h1 { font-size: 10pt; font-weight: bold; text-align: center; margin-bottom: 6px; border-bottom: 1.5px solid #000; padding-bottom: 3px; }
  .fig-label { text-align: center; font-size: 9pt; font-weight: bold; margin-top: 6px; border-top: 1.5px solid #000; padding-top: 3px; }
  .cols { display: flex; gap: 8px; }
  .col { flex: 1; border: 1px solid #000; padding: 4px 5px; border-radius: 2px; }
  .col-title { font-weight: bold; font-size: 8pt; margin-bottom: 3px; border-bottom: 1px solid #888; padding-bottom: 2px; }
  .b { border: 1px solid #000; padding: 2px 4px; font-size: 7.5pt; margin: 2px 0; }
  .c { text-align: center; font-size: 9pt; margin: 0; }
  .row { display: flex; gap: 6px; }
  .row > .b { flex: 1; }
  .proof { border: 1px solid #000; padding: 4px 5px; margin-top: 5px; border-radius: 2px; }
</style></head><body>
<h1>FIG. 16 — Request Coalescer, Phase Reuse Cache &amp; Decision Proof Object</h1>

<div class="cols">
  <div class="col">
    <div class="col-title">In-Flight Request Coalescer</div>
    <div class="b">(CA) CA: Outgoing Provider Request</div>
    <div class="c">↓</div>
    <div class="b">(CB) CB: Request Fingerprint — SHA-256 of: (provider, model, system_prompt, messages, max_tokens, temperature)</div>
    <div class="c">↓</div>
    <div class="b">(CC) CC: Fingerprint In Flight? &nbsp; No→(CD) &nbsp; Yes→(CE)</div>
    <div class="row" style="margin-top:2px;">
      <div>
        <div class="b">(CD) Originator — Start new call</div>
        <div class="b">(CF) In-Flight Map — fingerprint→Promise</div>
        <div class="b">(CG) Provider Response</div>
      </div>
      <div><div class="b">(CE) Waiter — Join promise</div></div>
    </div>
    <div class="c">↓</div>
    <div class="b"><strong>(CH) All Waiters Receive Shared Provider Outcome</strong><br>(success or failure — shared provider outcome)</div>
    <div class="c">↓</div>
    <div class="b">(CI) Remove from In-Flight Map on Settle</div>
  </div>

  <div class="col">
    <div class="col-title">Phase Reuse Cache</div>
    <div class="b">(PA) PA: Phase Execution Request</div>
    <div class="c">↓</div>
    <div class="b">(PB) PB: Compute Formal Cache Key (10 components): session_id + phase_id + input_hash + dependency_hash + prompt_ver + validator_ver + phase_logic_ver + handoff_ver + provider_key + route_type</div>
    <div class="c">↓</div>
    <div class="b">(PC) PC: Key Match? &nbsp; Miss→(PG) &nbsp; Hit→(PD)</div>
    <div class="row" style="margin-top:2px;">
      <div><div class="b">(PG) Execute — Phase Fresh</div></div>
      <div>
        <div class="b">(PD) Verify outputHash — SHA-256 cached output</div>
        <div class="b">(PE) Hash OK? &nbsp; Tampered→(PG) &nbsp; OK→(PF)</div>
        <div class="b">(PF) Reuse Cached Output</div>
      </div>
    </div>
  </div>
</div>

<div class="proof">
  <div class="col-title">Decision Proof Object</div>
  <div class="b">(QA) QA: Decision Execution Complete</div>
  <div class="row" style="margin-top:2px;">
    <div class="b" style="flex:1;">(QB) inputHash — SHA-256 normalized input</div>
    <div class="b" style="flex:1;">(QC) reasoningFingerprint — SHA-256 reasoning text</div>
    <div class="b" style="flex:1;">(QD) Build Proof Core — 14 canonical fields</div>
  </div>
  <div class="row" style="margin-top:2px;">
    <div class="b" style="flex:1;">(QE) sortKeys() recursively</div>
    <div class="b" style="flex:1;">(QF) computeExecutionHash — SHA-256 sorted fields</div>
  </div>
  <div class="b" style="margin-top:2px;">(QG) HMAC-SHA256(executionHash, server_secret) = signature</div>
  <div class="b" style="margin-top:2px;">(QH) DecisionProofObject + signature → verifyDecisionProof() — Recompute, validate HMAC, check replay hash, validate confidence</div>
</div>

<div class="fig-label">FIG. 16 &nbsp;|&nbsp; Request Coalescer, Phase Reuse Cache &amp; Decision Proof Object</div>
</body></html>`;

const FIG_17 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
.state-box { border: 1px solid #000; padding: 3px 5px; font-size: 8pt; margin: 2px 0; }
.state-ref { font-size: 7.5pt; font-weight: bold; }
</style></head><body>
<h1>FIG. 17 — Canonical Session State Machine &amp; Four-Layer Publication Contract</h1>

<div class="two-col">
  <div class="layer">
    <div class="layer-title">Session State Machine (Three-Layer Status)</div>
    <div class="section-label">Session-Layer States</div>
    <div class="state-box"><span class="state-ref">(S01)</span> in_progress → Input received, not yet running</div>
    <div class="state-box"><span class="state-ref">(S02)</span> running → Phase execution in progress</div>
    <div class="state-box"><span class="state-ref">(S03)</span> finalizing → All phases complete, synthesis underway</div>
    <div class="state-box"><span class="state-ref">(S04)</span> completed → Synthesis + 4-layer contract passed</div>
    <div class="state-box"><span class="state-ref">(S05)</span> completed_with_errors → Synthesis partial success</div>
    <div class="state-box"><span class="state-ref">(S06)</span> degraded → Baseline missing at completion</div>
    <div class="state-box"><span class="state-ref">(S07)</span> hardlocked → Hardlock triggered during execution</div>
    <div class="state-box"><span class="state-ref">(S08)</span> hardlocked_reviewable → Reviewable hardlock — admin may review</div>
    <div class="state-box"><span class="state-ref">(S09)</span> knowledge_gap → Knowledge gap detected — advisory</div>
    <div class="state-box"><span class="state-ref">(S10)</span> failed → Critical failure — unrecoverable</div>
  </div>

  <div style="display:flex; flex-direction:column; gap:6px;">
    <div class="layer">
      <div class="layer-title">Finalization-Layer Status</div>
      <div class="state-box"><span class="state-ref">(F01)</span> certified — Full output — all layers pass</div>
      <div class="state-box"><span class="state-ref">(F02)</span> advisory — Degraded — partial pass</div>
      <div class="state-box"><span class="state-ref">(F03)</span> withheld — No output — layer 1 fail</div>
      <div class="state-box"><span class="state-ref">(F04)</span> failed — Unrecoverable error</div>
    </div>
    <div class="layer">
      <div class="layer-title">Output-Layer Status</div>
      <div class="state-box"><span class="state-ref">(O01)</span> delivered — Payload snapshot frozen</div>
      <div class="state-box"><span class="state-ref">(O02)</span> pending — Awaiting synthesis</div>
      <div class="state-box"><span class="state-ref">(O03)</span> withheld — Content withheld</div>
      <div class="state-box"><span class="state-ref">(O04)</span> none — No output produced</div>
    </div>
  </div>
</div>

<div class="note-box" style="margin-top:8px;">
  <span class="state-ref">(DBL)</span> <strong>DB Persistence Enforcement — Canonical Legal Combinations</strong><br>
  Legal combination enforcement at database persistence layer (not application layer)<br>
  Any write producing an illegal combination of Session-Layer + Finalization-Layer + Output-Layer status<br>
  is rejected at the database level — governed to prevent inconsistent state via application execution paths
</div>

<div class="note-box" style="margin-top:6px;">
  <span class="state-ref">(TSL)</span> <strong>Terminal State Lock</strong><br>
  terminalStateLocked = true upon reaching any terminal state — configured to reject further writes<br>
  including writes attempted through administrative authorization paths
</div>

<div class="fig-label">FIG. 17 &nbsp;|&nbsp; Canonical Session State Machine &amp; Four-Layer Publication Contract</div>
</body></html>`;

const FIG_19 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 19 — Decision Class Convergence Engine</h1>

<div class="two-col">
  <div class="flow" style="flex:1;">
    <div class="wide-box"><strong>1901</strong> Synthesized Output Text</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1902</strong> Decision State Object</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1903</strong> Compute Pre-Scoring Integrity Hash SHA-256</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1904</strong> Score Each Decision Class</div>
  </div>

  <div class="flow" style="flex:1;">
    <div class="wide-box"><strong>1905</strong> Multi-Dimensional Scoring</div>
    <div class="connector">↓</div>
    <div style="display:flex; flex-direction:column; gap:3px;">
      <div class="wide-box"><strong>1906</strong> Reversibility Dimension</div>
      <div class="wide-box"><strong>1907</strong> Downside Risk Dimension</div>
      <div class="wide-box"><strong>1908</strong> Control Dimension</div>
      <div class="wide-box"><strong>1909</strong> Feasibility Dimension</div>
      <div class="wide-box"><strong>1910</strong> Upside Dimension</div>
    </div>
  </div>
</div>

<div class="layer" style="margin-top:6px;">
  <div class="layer-title">Hard Constraint Evaluation</div>
  <div class="flow">
    <div class="wide-box"><strong>1911</strong> Hard Constraint Rule<br>
      Downside Risk ≥ <em>configured threshold</em><br>
      AND Control ≤ <em>configured threshold</em>?
    </div>
    <div class="two-col" style="margin-top:4px;">
      <div class="flow">
        <div style="font-weight:bold; text-align:center;">Yes</div>
        <div class="wide-box"><strong>1912</strong> Hard-Blocked</div>
      </div>
      <div class="flow">
        <div style="font-weight:bold; text-align:center;">No (Eligible)</div>
        <div class="wide-box"><strong>1913</strong> Post-Normalization Winner<br>(Non-Blocked Classes)</div>
        <div class="connector">↓</div>
        <div class="wide-box"><strong>1914</strong> Pre-Normalization Winner<br>(Ignoring Hard-Blocked)</div>
      </div>
    </div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1915</strong> Pre ≠ Post Normalization Winner?<br>Yes → Set Divergence Flag A (1916)</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1917</strong> Lexical Pattern Match Output → Decision Class<br>Post-Norm Winner ≠ Text-Derived Class? → Set Divergence Flag B</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1918</strong> Re-Compute Integrity Hash — Assert = Pre-Scoring Hash</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>1919</strong> Persist Convergence Record: Winner · Flags · Hash</div>
  </div>
</div>

<div class="fig-label">FIG. 19 &nbsp;|&nbsp; Decision Class Convergence Engine</div>
</body></html>`;

const FIG_21 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 21 — Phase Grounding Mode Taxonomy and Fabrication Detection</h1>

<div class="wide-box" style="text-align:center; margin-bottom:6px;">
  <strong>2101</strong> Phase Grounding Mode Assignment
</div>

<div class="layer">
  <div class="layer-title">Grounding Mode Taxonomy</div>
  <table class="grid">
    <thead>
      <tr>
        <th>(2102) STRICT-EVIDENCE</th>
        <th>(2103) ABSTRACT-REASONING</th>
        <th>(2104) SYNTHESIS MODE</th>
        <th>(2105) MIXED MODE</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Evidence evaluation<br>High overlap threshold<br><em>Elevated enforcement on fail</em></td>
        <td>Cognitive modeling<br>Relaxed threshold<br>Abstraction expected</td>
        <td>Final synthesis phases<br>Highest abstraction tolerance<br>Vocabulary divergence OK</td>
        <td>All other phases<br>Soft enforcement<br>Quality demotion only</td>
      </tr>
    </tbody>
  </table>
</div>

<div class="layer" style="margin-top:6px;">
  <div class="layer-title">Entity Overlap Evaluation</div>
  <div class="flow">
    <div class="wide-box"><strong>2106</strong> Extract Named Entities from Phase Output</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>2107</strong> Compute Entity Overlap Ratio<br>Fraction Present in User Input or Prior Phase Outputs</div>
    <div class="connector">↓</div>
    <div class="wide-box"><strong>2108</strong> Overlap Ratio ≥ Mode Threshold? &nbsp; PASS / FAIL</div>
    <div class="two-col" style="margin-top:4px;">
      <div class="flow">
        <div style="font-weight:bold; text-align:center;">Strict-Evidence FAIL</div>
        <div class="wide-box"><strong>2109</strong> Elevated Enforcement<br>Failure</div>
      </div>
      <div class="flow">
        <div style="font-weight:bold; text-align:center;">Other Mode FAIL</div>
        <div class="wide-box"><strong>2110</strong> Soft Quality Demotion<br>Score Reduced — Session Quality Gate</div>
      </div>
    </div>
  </div>
</div>

<div class="layer" style="margin-top:6px;">
  <div class="layer-title">2111: Concrete Claim Fabrication Detector</div>
  <div class="boxes">
    <div class="box"><strong>2112</strong> Monetary Amount<br>Pattern Matching</div>
    <div class="box"><strong>2113</strong> Percentage Figure<br>Pattern Matching</div>
    <div class="box"><strong>2114</strong> Quoted Citation<br>Pattern Matching</div>
  </div>
  <div class="connector">↓</div>
  <div class="wide-box"><strong>2115</strong> Item Present in Output but Absent from User Input?<br>
    Yes → Flag as Potential Fabrication Signal
  </div>
  <div class="connector">↓</div>
  <div class="wide-box"><strong>2116</strong> Record in Session Audit Log → Quality Gate</div>
</div>

<div class="fig-label">FIG. 21 &nbsp;|&nbsp; Phase Grounding Mode Taxonomy and Fabrication Detection</div>
</body></html>`;

const FIG_20 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 20 — Cross-Session Anomaly Clustering Engine</h1>

<div class="flow">
  <div class="wide-box" style="text-align:center;"><strong>Session Reaches Terminal State</strong></div>
  <div class="connector">↓</div>

  <div class="layer">
    <div class="layer-title">2001: Terminal State Snapshot Assembly</div>
    <div class="boxes">
      <div class="box"><strong>2002</strong><br>Terminal Class Identifier</div>
      <div class="box"><strong>2003</strong><br>Advisory Warning Identifier Set</div>
      <div class="box"><strong>2004</strong><br>Quality Gate State Value</div>
      <div class="box"><strong>2005</strong><br>Integrity State Value</div>
    </div>
  </div>

  <div class="connector">↓</div>
  <div class="wide-box"><strong>2006</strong> Anomaly Criterion:<br>
    Terminal ≠ HEALTHY_COMPLETED<br>
    OR Warnings Non-Empty<br>
    OR QG/Integrity ≠ Pass?
  </div>
  <div class="connector" style="display:flex; gap:20px; justify-content:center; margin: 4px 0;">
    <span><strong>Not Anomalous</strong> → No Further Processing</span>
    <span><strong>Anomalous</strong> ↓</span>
  </div>
  <div class="connector">↓</div>

  <div class="wide-box"><strong>2007</strong> Compute Cluster Key<br>
    SHA-256 Canonical Concatenation<br>
    Terminal · Warnings · QG · Integrity → 32 Hex Chars
  </div>
  <div class="connector">↓</div>
  <div class="wide-box"><strong>2008</strong> Query Durable Relational Database<br>
    Record Exists? (Staging or Promoted)
  </div>

  <div class="two-col" style="margin-top:6px;">
    <div class="flow">
      <div style="text-align:center; font-weight:bold; margin-bottom:3px;">No Record</div>
      <div class="wide-box"><strong>2012</strong> Insert Staging<br>Occurrence Count = 1</div>
    </div>
    <div class="flow">
      <div style="text-align:center; font-weight:bold; margin-bottom:3px;">Staging Record Exists</div>
      <div class="wide-box"><strong>2013</strong> Increment Staging Count</div>
      <div class="connector">↓</div>
      <div class="wide-box"><strong>2014</strong> Count = configured promotion threshold?<br>Delete Staging → Insert Promoted</div>
      <div class="connector">↓</div>
      <div class="wide-box"><strong>2015</strong> Increment Promoted Count</div>
    </div>
  </div>

  <div class="connector">↓</div>
  <div class="wide-box">Canonical Audit Log Entry on Each Cluster Update</div>
</div>

<div class="fig-label">FIG. 20 &nbsp;|&nbsp; Cross-Session Anomaly Clustering Engine</div>
</body></html>`;

const FIG_22 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}</style></head><body>
<h1>FIG. 22 — Live Input Analyzer and Inevitability Detection</h1>

<div class="flow">
  <div class="wide-box"><strong>2201</strong> Input Event: User Composing Prompt</div>
  <div class="connector">↓</div>
  <div class="wide-box"><strong>2202</strong> Hard Time Budget<br>
    Sub-900-millisecond window — measured from trigger to result delivery
  </div>
  <div class="connector">↓</div>

  <div class="layer">
    <div class="layer-title">2203: AI-Assisted Rapid Analysis Pass (attempted within budget)</div>
    <div class="boxes">
      <div class="box"><strong>2204</strong><br>Contradiction Detection<br><span class="sub">Opposing premises / conflicting goals</span></div>
      <div class="box"><strong>2205</strong><br>Assumption Detection<br><span class="sub">Implicit premises silently inherited</span></div>
      <div class="box"><strong>2206</strong><br>Missing-Context Detection<br><span class="sub">Absent information weakening analysis</span></div>
      <div class="box"><strong>2207</strong><br>Difficulty Classification<br><span class="sub">trivial / express / analyze / deep</span></div>
    </div>
  </div>

  <div class="connector">↓</div>
  <div class="wide-box"><strong>2208</strong> Inevitability Determination<br>
    Set to true only when prompt outcome is structurally pre-determined<br>
    (i.e., outcome assessed as structurally stable under evaluated conditions)<br>
    False by default
  </div>
  <div class="connector">↓</div>

  <div class="wide-box"><strong>2209</strong> Time Budget Expires Before AI Pass Completes?</div>
  <div class="two-col" style="margin-top:5px;">
    <div class="flow">
      <div style="text-align:center; font-weight:bold; margin-bottom:3px;">No — AI Pass Completed</div>
      <div class="wide-box">Full signals from 2204–2208</div>
    </div>
    <div class="flow">
      <div style="text-align:center; font-weight:bold; margin-bottom:3px;">Yes — Fallback</div>
      <div class="wide-box"><strong>2210</strong> Pattern-Based Fallback<br>
        Pre-compiled regex patterns<br>
        Partial contradiction + assumption signals<br>
        No AI model call<br>
        Inevitability determination: always false
      </div>
    </div>
  </div>

  <div class="connector">↓</div>
  <div class="wide-box"><strong>2211</strong> Combined Pre-Submission Result<br>
    Contradiction signals + Assumption signals + Missing-context signals<br>
    + Difficulty tier + Inevitability determination<br>
    → Returned to user interface before input submission
  </div>
</div>

<div class="fig-label">FIG. 22 &nbsp;|&nbsp; Live Input Analyzer and Inevitability Detection</div>
</body></html>`;

// ─── FORMERLY SVG FIGURES — NOW REBUILT AS CLEAN HTML ────────────────────────

const FIG_02 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
.fc { display:flex; flex-direction:column; align-items:center; gap:2px; }
.fb { border:1px solid #000; padding:4px 8px; font-size:8.5pt; text-align:center; width:72%; }
.arr { font-size:11pt; text-align:center; margin:1px 0; }
.br { display:flex; gap:8px; width:100%; margin:3px 0; }
.bc { display:flex; flex-direction:column; align-items:center; gap:2px; flex:1; }
.lbl { font-size:8pt; font-weight:bold; text-align:center; }
</style></head><body>
<h1>FIG. 2 — Phase Execution Pipeline with Validation Gates</h1>
<div class="fc">
  <div class="fb"><span class="ref">(210)</span> 210: Receive Validated Request</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(211)</span> 211: Execution Governor — Classify Input Complexity</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(212)</span> 212: Route Decision — EXPRESS or ANALYZE?</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">EXPRESS</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(213E)</span> 213E: Phase 1 — Baseline<br>First-Pass Generation</div>
    </div>
    <div class="bc">
      <div class="lbl">ANALYZE</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(213A)</span> 213A: Phase 1 — Alignment<br>Calibration &amp; Domain Frame</div>
    </div>
  </div>

  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(214)</span> 214: Content-Aware Skip Gate?</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">Skip</div>
      <div style="font-size:8pt;text-align:center;">(proceed to next phase)</div>
    </div>
    <div class="bc">
      <div class="lbl">Execute</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(216)</span> 216: Phase N — Active Phase<br>LLM Call + Validation</div>
    </div>
  </div>

  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(217)</span> 217: Validation Passed?</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">PASS</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(221)</span> 221: Compute Phase Hash<br>Append to Proof Chain</div>
      <div class="arr">↓</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(222)</span> 222: More Phases?<br><span style="font-size:8pt;">Yes → loop back &nbsp;|&nbsp; No ↓</span></div>
    </div>
    <div class="bc">
      <div class="lbl">FAIL &lt;3</div>
      <div style="font-size:8pt;text-align:center;">Retry initiated<br>(back to 216)</div>
    </div>
    <div class="bc">
      <div class="lbl">FAIL ≥3 / Hardlock</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(500)</span> 500: Hardlock Manager<br>Terminate Session</div>
    </div>
  </div>

  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(223)</span> 223: Synthesis Engine — Final Answer Generation</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(224-226)</span> 224–226: Publication Contract — <strong>certified / advisory / withheld</strong></div>
</div>
<div class="fig-label">FIG. 2 &nbsp;|&nbsp; Phase Execution Pipeline with Validation Gates</div>
</body></html>`;

const FIG_03 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
.fc { display:flex; flex-direction:column; align-items:center; gap:2px; }
.fb { border:1px solid #000; padding:4px 8px; font-size:8.5pt; text-align:center; width:75%; }
.arr { font-size:11pt; text-align:center; margin:1px 0; }
.br { display:flex; gap:10px; width:100%; margin:3px 0; }
.bc { display:flex; flex-direction:column; align-items:center; gap:2px; flex:1; }
.lbl { font-size:8pt; font-weight:bold; text-align:center; }
</style></head><body>
<h1>FIG. 3 — Constraint Selection Engine (CSE)</h1>
<div class="fc">
  <div class="fb"><span class="ref">(400)</span> 400: CSE Entry — Receive Raw Constraint Set</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(401)</span> 401: Atomic Constraint Parser — Decompose &amp; Normalize Blobs</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(402)</span> 402: Extract Constraint Atoms — Normalize &amp; Deduplicate</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(403)</span> 403: Multi-Axis Scoring Grid<br>
    w1 · Severity Score &nbsp; w2 · Breadth Score &nbsp; w3 · Reversibility Score<br>
    w4 · Stakeholder Impact &nbsp; w5 · Temporal Urgency</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(404)</span> 404: Rank All Constraints by Composite Score</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(405)</span> 405: Unique Dominant Constraint Identified?</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">Yes</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(406)</span> 406: Select Dominant Constraint<br>Lock as Governing Rule</div>
    </div>
    <div class="bc">
      <div class="lbl">No</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(407)</span> 407: Tie-Break Protocol<br>Severity → Reversibility Cascade</div>
      <div class="arr">↓ (→ 406)</div>
    </div>
  </div>

  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(408)</span> 408: Cross-Constraint Conflict Check</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">No conflict</div>
      <div class="arr">↓</div>
    </div>
    <div class="bc">
      <div class="lbl">Conflict</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(409)</span> 409: Conflict Resolution<br>Defer to Dominant + Flag</div>
      <div class="arr">↓</div>
    </div>
  </div>

  <div class="fb"><span class="ref">(410)</span> 410: Inject into DecisionRuntimeState — Propagate to All Phases</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(413)</span> 413: Constraint Locked — Phase Execution Authorized</div>
</div>
<div class="fig-label">FIG. 3 &nbsp;|&nbsp; Constraint Selection Engine — Dominant Constraint Determination</div>
</body></html>`;

const FIG_05 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { margin: 0.5in; font-size: 8pt; }
h1 { font-size: 11pt; }
.fig-label { font-size: 9pt; }
.layer-title { font-size: 9pt; }
.wide-box { font-size: 8pt; }
.note-box { font-size: 7.5pt; }
.ref { font-size: 7pt; }
.arr { text-align:center; font-size:10pt; margin:1px 0; }
</style></head><body>
<h1>FIG. 5 — Canonical Proof Chain v4</h1>
<div class="two-col" style="gap:10px; align-items:flex-start;">
  <div style="flex:1; display:flex; flex-direction:column; gap:5px;">

    <div class="layer">
      <div class="layer-title">700: Session Input Block</div>
      <div class="wide-box"><span class="ref">(710)</span> 710: session_id (UUID) &nbsp;|&nbsp; <span class="ref">(711)</span> 711: timestamp_utc</div>
      <div class="wide-box"><span class="ref">(712)</span> 712: prompt_hash (SHA-256) &nbsp;|&nbsp; <span class="ref">(713)</span> 713: route_profile</div>
      <div class="wide-box"><span class="ref">(714)</span> 714: inputContentType &nbsp;|&nbsp; <span class="ref">(715)</span> 715: model parameters</div>
    </div>

    <div class="layer">
      <div class="layer-title">720: Phase Hash Chain</div>
      <div class="wide-box"><span class="ref">(721)</span> 721: Phase 1 Hash — HMAC-SHA256<br>(genesis + phase_id + output + result)</div>
      <div class="arr">↓ chained</div>
      <div class="wide-box"><span class="ref">(722)</span> 722: Phase 2 Hash<br>(prev hash + phase_id + output)</div>
      <div class="arr">↓ &hellip;</div>
      <div class="wide-box"><span class="ref">(723)</span> 723: Phase N Hash<br>(prev + phase_id + output + result)</div>
      <div class="note-box" style="margin-top:3px;">Chain: each hash includes all prior hashes</div>
    </div>

    <div class="layer">
      <div class="layer-title">730: Constraint Evidence Block</div>
      <div class="wide-box"><span class="ref">(731)</span> 731: dominant_constraint_id</div>
      <div class="wide-box"><span class="ref">(732)</span> 732: composite_score &nbsp;|&nbsp; <span class="ref">(733)</span> 733: conflict_flags (array)</div>
      <div class="wide-box"><span class="ref">(734)</span> 734: phase_route_family &nbsp;|&nbsp; <span class="ref">(735)</span> 735: commutativity map</div>
      <div class="wide-box"><span class="ref">(736)</span> 736: override_log</div>
    </div>

  </div>

  <div style="flex:1; display:flex; flex-direction:column; gap:5px;">

    <div class="layer">
      <div class="layer-title">740: Certificate Object (Decision Proof)</div>
      <div class="wide-box"><span class="ref">(741)</span> 741: run_id (UUID) &nbsp;|&nbsp; <span class="ref">(742)</span> 742: session_id</div>
      <div class="wide-box"><span class="ref">(743)</span> 743: execution_hash — SHA-256 (sorted fields, key-order invariant)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(745)</span> 745: final_chain_hash — HMAC-SHA256<br>(Phase N Hash + constraint_block + publication_state)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(746)</span> 746: HMAC Signature<br>HMAC-SHA256(execution_hash, server_secret) — tamper-evident binding</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(747)</span> 747: publication_state: certified | advisory | withheld</div>
      <div class="wide-box"><span class="ref">(748)</span> 748: reproduction_nonce (Reproduce Execution)</div>
      <div class="wide-box"><span class="ref">(749)</span> 749: timestamp_utc &nbsp;|&nbsp; <span class="ref">(750)</span> 750: model_provider</div>
    </div>

    <div class="layer">
      <div class="layer-title">760: Verification Function</div>
      <div class="wide-box"><span class="ref">(761)</span> 761: Recompute execution_hash from fields</div>
      <div class="wide-box"><span class="ref">(762)</span> 762: Validate HMAC signature</div>
      <div class="wide-box"><span class="ref">(763)</span> 763: Check replay.inputHash == top-level inputHash</div>
      <div class="wide-box"><span class="ref">(764)</span> 764: Report field-level mismatches as structured diffs</div>
    </div>

  </div>
</div>
<div class="fig-label">FIG. 5 &nbsp;|&nbsp; Canonical Proof Chain v4 — Hash-Chain Certificate Architecture</div>
</body></html>`;

const FIG_06 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
.fc { display:flex; flex-direction:column; align-items:center; gap:2px; }
.fb { border:1px solid #000; padding:4px 8px; font-size:8.5pt; text-align:center; width:78%; }
.arr { font-size:11pt; text-align:center; margin:1px 0; }
.br { display:flex; gap:8px; width:100%; margin:3px 0; }
.bc { display:flex; flex-direction:column; align-items:center; gap:2px; flex:1; }
.lbl { font-size:8pt; font-weight:bold; text-align:center; margin-bottom:2px; }
</style></head><body>
<h1>FIG. 6 — Referee Module: Inter-Phase Semantic Coherence Verification</h1>
<div class="fc">
  <div class="fb"><span class="ref">(600)</span> 600: Referee Trigger — Phase N Completes</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(601)</span> 601: Gather Phase Outputs — Phase 1 through Phase N</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(602)</span> 602: Spine Integrity Check — Entity Grounding Validation<br>Named entities consistent? Premises non-contradictory?</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(603)</span> 603: Cross-Phase Contradiction Detection — Claim A vs. Claim B — Factual drift analysis</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(604)</span> 604: AI-Powered Semantic Coherence Score — LLM referee call</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(605)</span> 605: Coherence Score ≥ Minimum Threshold?</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">Yes</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(606)</span> 606: Decision-to-Evidence Alignment Gate<br>Evidence supports decision? Epistemic grounding OK?</div>
      <div class="br">
        <div class="bc">
          <div style="font-size:7.5pt;font-weight:bold;">Yes</div>
          <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(609)</span> 609: EFDL Check<br>Emergent Function Detection Layer</div>
          <div style="font-size:7.5pt;text-align:center;">Novel? → <strong>(612)</strong> Log / Alert<br>No → <strong>(613)</strong> Referee PASS</div>
          <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(613)</span> 613: Referee PASS — Authorize Synthesis</div>
          <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(614-615)</span> Forward to Synthesis — Full Certification or Advisory</div>
        </div>
        <div class="bc">
          <div style="font-size:7.5pt;font-weight:bold;">No</div>
          <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(610)</span> 610: Flag for Advisory — Log Evidence Gap</div>
        </div>
      </div>
    </div>
    <div class="bc">
      <div class="lbl">No</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(607)</span> 607: Self-Correction Trigger<br>Inject Correction Prompt into Next Phase</div>
      <div class="arr">↓</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(608)</span> 608: Alignment Passed?<br><span style="font-size:8pt;">No → (610) &nbsp;|&nbsp; Yes → (609)</span></div>
    </div>
  </div>
</div>
<div class="fig-label">FIG. 6 &nbsp;|&nbsp; Referee Module — Inter-Phase Semantic Coherence Verification</div>
</body></html>`;

const FIG_09 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
.fc { display:flex; flex-direction:column; align-items:center; gap:2px; }
.fb { border:1px solid #000; padding:4px 8px; font-size:8.5pt; text-align:center; width:80%; }
.arr { font-size:11pt; text-align:center; margin:1px 0; }
.br { display:flex; gap:6px; width:100%; margin:3px 0; }
.bc { display:flex; flex-direction:column; align-items:center; gap:2px; flex:1; }
.lbl { font-size:8pt; font-weight:bold; text-align:center; margin-bottom:2px; }
</style></head><body>
<h1>FIG. 9 — Adaptive Routing &amp; Phase Classification</h1>
<div class="fc">
  <div class="fb"><span class="ref">(200)</span> 200: Request Received — Raw User Prompt</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(201)</span> 201: Input Normalization — Strip PII Markers — Detect Content Type</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(202)</span> 202: inputContentType Detection</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">Factual</div>
      <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(203F)</span> 203F: Apply Factual Domain Frame</div>
    </div>
    <div class="bc">
      <div class="lbl">Interpretive</div>
      <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(203I)</span> 203I: Apply Interpretive Domain Frame</div>
    </div>
    <div class="bc">
      <div class="lbl">User Override</div>
      <div class="wide-box" style="width:100%;text-align:center;font-size:8pt;"><span class="ref">(203O)</span> 203O: Apply User-Selected Content Type</div>
    </div>
  </div>

  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(204)</span> 204: Execution Governor — Complexity Scoring<br>Token density · Domain specificity · Ambiguity index · Decision shape detection</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(205)</span> 205: Route Assignment</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">Low complexity</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(206E)</span> 206E: EXPRESS Mode<br>2-Phase Pipeline</div>
    </div>
    <div class="bc">
      <div class="lbl">High complexity</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(206A)</span> 206A: ANALYZE Mode<br>Full Phase Set</div>
    </div>
  </div>

  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(207)</span> 207: Phase Classification<br>REQUIRED_ENFORCEMENT_PHASE → configured for execution regardless of content type<br>OPTIONAL_ENHANCEMENT_PHASE → content-aware gate</div>
  <div class="arr">↓</div>
  <div class="fb"><span class="ref">(208)</span> 208: Skip Gate per Phase</div>

  <div class="br">
    <div class="bc">
      <div class="lbl">Irrelevant</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(209B)</span> 209B: Dim Phase<br>Log Skip Reason</div>
    </div>
    <div class="bc">
      <div class="lbl">Relevant</div>
      <div class="wide-box" style="width:100%;text-align:center;"><span class="ref">(209A)</span> 209A: Execute Phase<br>Full LLM Call</div>
    </div>
  </div>
</div>
<div class="fig-label">FIG. 9 &nbsp;|&nbsp; Adaptive Routing &amp; Phase Classification</div>
</body></html>`;

const FIG_10 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { font-size: 8pt; }
.layer-title { font-size: 9pt; }
.wide-box { font-size: 8pt; }
.box { font-size: 8pt; min-width: 0; }
.ref { font-size: 7pt; }
</style></head><body>
<h1>FIG. 10 — Multi-Perspective Analysis Engine &amp; Synthesis Harness</h1>

<div class="layer">
  <div class="layer-title">1000: Multi-Perspective Analysis Engine</div>
  <div class="wide-box"><span class="ref">(1001)</span> 1001: Normalized Request + Domain Frame + Constraint Set</div>
  <div class="wide-box" style="margin-top:3px;"><span class="ref">(1002)</span> 1002: Perspective Selector — Dynamic perspective set based on domain + content type</div>
  <div class="layer-title" style="font-size:8.5pt; margin-top:4px;">1003: Parallel Perspective Threads</div>
  <div class="boxes">
    <div class="box"><span class="ref">(1003A)</span> 1003A: Analytical<br><em>Logic-first</em></div>
    <div class="box"><span class="ref">(1003B)</span> 1003B: Empirical<br><em>Evidence-first</em></div>
    <div class="box"><span class="ref">(1003C)</span> 1003C: Critical<br><em>Adversary Pass</em></div>
    <div class="box"><span class="ref">(1003D)</span> 1003D: Domain-Specific<br><em>Field Context</em></div>
  </div>
  <div class="wide-box" style="margin-top:3px;"><span class="ref">(1004)</span> 1004: Normalize Perspective Outputs to Shared Structural Schema</div>
</div>

<div class="layer" style="margin-top:5px;">
  <div class="layer-title">1010: Cognitive Modeling Layer</div>
  <div class="boxes">
    <div class="box"><span class="ref">(1011)</span> 1011: Adaptive Intensity Scoring<br>Prompt complexity · Domain depth · Evidence density</div>
    <div class="box"><span class="ref">(1012)</span> 1012: Evidence Grounding<br>Epistemic control · Premise tracking · Uncertainty flagging</div>
    <div class="box"><span class="ref">(1013)</span> 1013: WHY Logic Correctness<br>Non-contradiction check · Causal chain validation · Inference integrity</div>
  </div>
</div>

<div class="layer" style="margin-top:5px;">
  <div class="layer-title">1020: Synthesis Isolation Harness</div>
  <div class="boxes">
    <div class="box"><span class="ref">(1021)</span> 1021: Field-First Generation<br>6 Output Fields via Targeted LLM Calls</div>
    <div class="box"><span class="ref">(1022)</span> 1022: Structured Adversary Pass<br>Challenge each field</div>
    <div class="box"><span class="ref">(1023)</span> 1023: Decision Strength<br>Composite score</div>
    <div class="box"><span class="ref">(1024)</span> 1024: Confidence Unification<br>Single value to public output</div>
  </div>
</div>

<div class="layer" style="margin-top:5px;">
  <div class="layer-title">1030: Public Output Layer</div>
  <div class="boxes">
    <div class="box"><span class="ref">(1031)</span> 1031: Synthesized Result<br><em>Hero Output</em></div>
    <div class="box"><span class="ref">(1032)</span> 1032: Standard AI First-Pass Baseline</div>
    <div class="box"><span class="ref">(1033)</span> 1033: Certification Badge<br>certified / advisory / withheld</div>
    <div class="box"><span class="ref">(1034)</span> 1034: Proof Certificate Link<br>/verify/:runId</div>
  </div>
</div>

<div class="fig-label">FIG. 10 &nbsp;|&nbsp; Multi-Perspective Analysis Engine &amp; Synthesis Isolation Harness</div>
</body></html>`;

const FIG_11 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { font-size: 8pt; }
.layer-title { font-size: 9pt; }
.wide-box { font-size: 8pt; }
.ref { font-size: 7pt; }
.step { border:1px solid #000; padding:4px 6px; font-size:8pt; margin:2px 0; }
.step .sn { font-weight:bold; font-size:8.5pt; display:block; margin-bottom:1px; }
.arr { text-align:center; font-size:10pt; margin:1px 0; }
.rbox { border:1px solid #000; padding:3px 5px; font-size:7.5pt; margin:2px 0; text-align:center; }
</style></head><body>
<h1>FIG. 11 — Deterministic Cognitive Pipeline: 9-Step Pre-Phase Layer</h1>
<div class="two-col" style="gap:10px; align-items:flex-start;">

  <div style="flex:2;">
    <div class="layer">
      <div class="layer-title">1100: Pre-Phase Cognitive Pipeline (Configured Sequential Execution)</div>
      <div class="step"><span class="ref">(1101)</span><span class="sn">STEP 1: Problem Model Construction</span>entities, goals, constraints, knownFacts, unknowns, assumptions (type/fragility), causalLinks, modelHash (SHA-256)</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1102)</span><span class="sn">STEP 2: Hypothesis Generation</span>Ranked Hypothesis set with evidenceSupport, assumptionFragility, explanatoryPower, constraintFit</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1103)</span><span class="sn">STEP 3: Adversarial Challenge</span>Per hypothesis: 4 Boolean flags: contradiction, unsupported assumption, inferior explanation, scenario failure</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1104)</span><span class="sn">STEP 4: Uncertainty Map</span>supportedClaims, assumptions, criticalUnknowns, fragilePoints, confidenceLevel: high | medium | low</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1105)</span><span class="sn">STEP 5: Evidence Grounding</span>Epistemic control: premise tracking, source grounding, uncertainty flagging</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1106)</span><span class="sn">STEP 6: Consequence Simulation</span>primaryOutcome, secondaryEffects, worstCase, reversibility, timeHorizon, failureSeverity</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1107)</span><span class="sn">STEP 7: Knowledge Confidence</span>Session-level confidence score: verified facts vs. inference ratio</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1108)</span><span class="sn">STEP 8: Cognitive Commit Token</span>HMAC(problemModel + hypotheses + uncertaintyMap + evidenceGrounding + consequences) → appended to Proof Chain</div>
      <div class="arr">↓</div>
      <div class="step"><span class="ref">(1109)</span><span class="sn">STEP 9: Inevitability Evaluation</span>5 criteria: dominantConstraintIdentifiable, nonRecoverableDownside, timeSensitive, isDecisionRequest</div>
    </div>
  </div>

  <div style="flex:1; display:flex; flex-direction:column; gap:4px; padding-top:30px;">
    <div class="rbox"><span class="ref">(1110)</span> 1110: All 5 Criteria Met?</div>
    <div style="display:flex; gap:4px;">
      <div style="flex:1; text-align:center; font-size:7.5pt; font-weight:bold;">No</div>
      <div style="flex:1; text-align:center; font-size:7.5pt; font-weight:bold;">Yes</div>
    </div>
    <div style="display:flex; gap:4px;">
      <div class="rbox" style="flex:1;"><span class="ref">(1112)</span> 1112: Normal Phase Execution Route</div>
      <div class="rbox" style="flex:1;"><span class="ref">(1111)</span> 1111: Execution Override — 6-Phase Minimal Route</div>
    </div>
    <div class="arr">↓</div>
    <div class="rbox"><span class="ref">(1113)</span> 1113: Phase Pipeline Execution<br>Cognitive Products Injected into DecisionRuntimeState</div>
  </div>

</div>
<div class="fig-label">FIG. 11 &nbsp;|&nbsp; Deterministic Cognitive Pipeline — 9-Step Pre-Phase Reasoning</div>
</body></html>`;

const FIG_13 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { font-size: 8pt; }
.layer-title { font-size: 9pt; }
.wide-box { font-size: 8pt; }
.box { font-size: 8pt; min-width: 0; }
.ref { font-size: 7pt; }
.fc { display:flex; flex-direction:column; align-items:center; gap:2px; }
.arr { text-align:center; font-size:10pt; margin:1px 0; }
.fb { border:1px solid #000; padding:3px 6px; font-size:8pt; text-align:center; }
.lbl { font-size:7.5pt; font-weight:bold; text-align:center; }
</style></head><body>
<h1>FIG. 13 — ADES Containment, Artifact Class System &amp; Delivery Gate</h1>

<div class="two-col" style="gap:8px; align-items:flex-start; margin-bottom:6px;">
  <div class="layer" style="flex:1;">
    <div class="layer-title">1300: ADES Containment States (Runtime-Only)</div>
    <div class="wide-box"><span class="ref">(1301)</span> ades_ok — No violations</div>
    <div class="wide-box"><span class="ref">(1302)</span> ades_warning_recoverable — Minor; recoverable</div>
    <div class="wide-box"><span class="ref">(1303)</span> ades_contradiction_repairable — Repair attempted</div>
    <div class="wide-box"><span class="ref">(1304)</span> ades_contradiction_unresolved — Repair failed → BLOCK</div>
    <div class="wide-box"><span class="ref">(1305)</span> ades_blocking_withhold_required — withhold-required state</div>
  </div>
  <div class="layer" style="flex:1;">
    <div class="layer-title">1310: Artifact Class Taxonomy</div>
    <div class="wide-box"><span class="ref">(1311)</span> user_final_answer → DELIVERABLE</div>
    <div class="wide-box"><span class="ref">(1312)</span> withhold_message → DELIVERABLE (withhold path)</div>
    <div class="wide-box"><span class="ref">(1313)</span> user_partial_answer → CONDITIONAL</div>
    <div class="wide-box"><span class="ref">(1314)</span> internal_enforcement_diagnostic → BLOCKED</div>
    <div class="wide-box"><span class="ref">(1315)</span> audit_note → BLOCKED</div>
    <div class="wide-box"><span class="ref">(1316)</span> quality_gate_note → BLOCKED</div>
    <div class="wide-box"><span class="ref">(1317)</span> phase_intermediate → BLOCKED</div>
  </div>
</div>

<div class="layer">
  <div class="layer-title">1320: ADES Diagnostic Leak Scanner</div>
  <div class="wide-box"><span class="ref">(1321)</span> 1321: Regex Bank — Scans for: ades_ok, ades_warning_*, ades_contradiction_*, [ades], ades state, enforcement state, decision space contradiction, route_contamination_detected, all InternalTerminalState identifiers — Bank extends automatically when new identifiers added</div>
</div>

<div class="fc" style="margin-top:6px;">
  <div class="fb" style="width:70%;"><span class="ref">(1340)</span> 1340: Candidate Output — Produced by Synthesis Engine</div>
  <div class="arr">↓</div>
  <div class="fb" style="width:70%;"><span class="ref">(1341)</span> 1341: Artifact Class Check</div>
  <div style="display:flex; gap:8px; width:100%; margin:3px 0;">
    <div class="fc" style="flex:1;">
      <div class="lbl">Non-deliverable</div>
      <div class="fb" style="width:100%;"><span class="ref">(1342)</span> 1342: BLOCKED BY CLASS</div>
    </div>
    <div class="fc" style="flex:1;">
      <div class="lbl">Deliverable</div>
      <div class="fb" style="width:100%;"><span class="ref">(1343)</span> 1343: ADES Leak Scan</div>
      <div class="arr">↓</div>
      <div class="fb" style="width:100%;"><span class="ref">(1344)</span> 1344: Leak Found?</div>
      <div style="display:flex; gap:6px; width:100%; margin:2px 0;">
        <div class="fc" style="flex:1;">
          <div class="lbl">Clean</div>
          <div class="fb" style="width:100%;"><span class="ref">(1345)</span> 1345: ADES State?</div>
          <div style="display:flex; gap:4px; width:100%; margin:2px 0;">
            <div class="fc" style="flex:1;">
              <div style="font-size:7pt;">blocking/unresolved</div>
              <div class="fb" style="width:100%; font-size:7.5pt;"><span class="ref">(1346)</span> WITHHELD<br>withhold_message</div>
            </div>
            <div class="fc" style="flex:1;">
              <div style="font-size:7pt;">ades_ok/warning</div>
              <div class="fb" style="width:100%; font-size:7.5pt;"><span class="ref">(1349)</span> DELIVERED<br>Payload Frozen</div>
            </div>
          </div>
        </div>
        <div class="fc" style="flex:1;">
          <div class="lbl">Leak found</div>
          <div class="fb" style="width:100%;"><span class="ref">(1344b)</span> BLOCKED<br>Leak Detected</div>
        </div>
      </div>
    </div>
  </div>
  <div class="fb" style="width:70%; margin-top:4px;"><span class="ref">(1350)</span> 1350: ASYNC Post-Delivery — Quality gate, ECPE, certificates</div>
</div>

<div class="fig-label">FIG. 13 &nbsp;|&nbsp; ADES Containment, Artifact Class System &amp; Delivery Gate State Machine</div>
</body></html>`;

const FIG_14 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { font-size: 8pt; margin: 0.45in; }
h1 { font-size: 10.5pt; }
.layer-title { font-size: 8.5pt; }
.wide-box { font-size: 7.5pt; margin: 2px 0; padding: 3px 5px; }
.ref { font-size: 7pt; }
.fig-label { font-size: 8.5pt; }
.arr { text-align:center; font-size:10pt; margin:1px 0; }
.dim { border:1px solid #000; padding:2px 4px; font-size:7pt; margin:1px 0; }
</style></head><body>
<h1>FIG. 14 — Adaptive Memory Engine &amp; ECPE 12-Dimension Credibility Scoring</h1>

<div class="two-col" style="gap:10px; align-items:flex-start;">

  <div style="flex:1;">
    <div class="layer">
      <div class="layer-title">1400: Adaptive Memory Engine (Cross-Session)</div>
      <div class="layer-title" style="font-size:8pt;">1401: Membership Gate (Fail-Closed)</div>
      <div class="wide-box">Check 1: User has linked org</div>
      <div class="wide-box">Check 2: Org has active non-free plan</div>
      <div class="wide-box">Check 3: Plan is active</div>
      <div class="wide-box">Check 4: Period ≤ 45 days</div>
      <div class="wide-box">Any fail → empty</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1402)</span> 1402: Empty Result — No memory injected (fail-closed)</div>
      <div class="wide-box">All pass ↓</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1403)</span> 1403: Load Memory Entries for User</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1404)</span> 1404: Filter: decayScore ≥ 0.15 (pruneThreshold)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1405)</span> 1405: Composite Retrieval Ranking<br>retrievalScore = impactWeight × confidenceScore × decayScore × log2(recurrenceCount + 1)<br>Top 8 entries selected (max retrieval)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1406)</span> 1406: Integrity Pass?</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div style="flex:1; font-size:7.5pt; text-align:center;">Fail → blocked</div>
        <div style="flex:1; font-size:7.5pt; text-align:center;">Pass ↓</div>
      </div>
      <div class="wide-box"><span class="ref">(1407)</span> 1407: Context Block Injection<br>'HISTORICAL SIGNALS (read-only)'<br>memoryInfluenceScore computed<br>Injected into phase system prompt</div>
    </div>
  </div>

  <div style="flex:1;">
    <div class="layer">
      <div class="layer-title">1420: ECPE Credibility Engine (12-Dimension)</div>
      <div class="wide-box"><span class="ref">(1421)</span> 1421: Evidence Object</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1422)</span> 1422: 12-Dimension Scoring (Weighted)</div>
      <div style="display:flex; gap:3px; flex-wrap:nowrap; margin:3px 0;">
        <div style="flex:1; display:flex; flex-direction:column; gap:1px;">
          <div class="dim"><span class="ref">(D01)</span> traceability 0.10</div>
          <div class="dim"><span class="ref">(D02)</span> verification 0.12</div>
          <div class="dim"><span class="ref">(D03)</span> methodological quality 0.10</div>
          <div class="dim"><span class="ref">(D04)</span> sample adequacy 0.08</div>
          <div class="dim"><span class="ref">(D05)</span> domain relevance 0.09</div>
          <div class="dim"><span class="ref">(D06)</span> temporal relevance 0.07</div>
        </div>
        <div style="flex:1; display:flex; flex-direction:column; gap:1px;">
          <div class="dim"><span class="ref">(D07)</span> independence 0.10</div>
          <div class="dim"><span class="ref">(D08)</span> internal consistency 0.09</div>
          <div class="dim"><span class="ref">(D09)</span> cross-evidence consistency 0.08</div>
          <div class="dim"><span class="ref">(D10)</span> falsifiability 0.06</div>
          <div class="dim"><span class="ref">(D11)</span> construct precision 0.06</div>
          <div class="dim"><span class="ref">(D12)</span> manipulation risk 0.05</div>
        </div>
      </div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1423)</span> 1423: Source Type Cap Applied?</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div style="flex:1; text-align:center; font-size:7pt; font-weight:bold;">Yes, cap ↓</div>
        <div style="flex:1; text-align:center; font-size:7pt; font-weight:bold;">No cap ↓</div>
      </div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div class="dim" style="flex:1; padding:3px 4px; font-size:7.5pt; border:1px solid #000;"><span class="ref">(1424)</span> 1424: Score Capped at Source Max</div>
        <div class="dim" style="flex:1; padding:3px 4px; font-size:7.5pt; border:1px solid #000;"><span class="ref">(1425)</span> 1425: Score Uncapped</div>
      </div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1426)</span> 1426: Strength Factor Score<br>directness, effectMagnitude, specificity, replicationSupport</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1427)</span> 1427: Claim Type Weight Lookup<br>causal(0.9) &gt; predictive(0.8) &gt; correlational(0.7)<br>evaluative(0.6) &gt; descriptive(0.5)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(1428)</span> 1428: Composite Credibility + Strength Score<br>Used for Evidence Weighting in Synthesis</div>
    </div>
  </div>

</div>
<div class="fig-label">FIG. 14 &nbsp;|&nbsp; Adaptive Memory Engine &amp; ECPE 12-Dimension Credibility Scoring</div>
</body></html>`;

const FIG_15 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { font-size: 8pt; margin: 0.45in; }
h1 { font-size: 10.5pt; }
.layer-title { font-size: 8.5pt; }
.wide-box { font-size: 8pt; margin: 2px 0; padding: 3px 5px; }
.ref { font-size: 7pt; }
.fig-label { font-size: 8.5pt; }
.arr { text-align:center; font-size:10pt; margin:1px 0; }
</style></head><body>
<h1>FIG. 15 — Falsifiability Evaluation Layer &amp; Attachment Processing Pipeline</h1>

<div class="two-col" style="gap:10px; align-items:flex-start;">

  <div style="flex:1;">
    <div class="layer">
      <div class="layer-title">Falsifiability Evaluation Layer</div>
      <div class="wide-box"><span class="ref">(FA)</span> FA: Synthesis Output (Conditional Predictions Extracted)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(FB)</span> FB: Falsifiability Capture<br>Observable condition gate · Vague-phrasing rejection<br>Timeframe parser · Content hash (prevent duplicate enrollment)</div>
      <div class="arr">↓</div>
      <div style="display:flex; gap:4px;">
        <div style="flex:1; font-size:7.5pt; text-align:center; font-weight:bold;">Invalid</div>
        <div style="flex:1; font-size:7.5pt; text-align:center; font-weight:bold;">Valid</div>
      </div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div class="wide-box" style="flex:1;"><span class="ref">(FX)</span> FX: Rejected (non-blocking)</div>
        <div style="flex:1; display:flex; flex-direction:column; gap:2px;">
          <div class="wide-box"><span class="ref">(FC)</span> FC: Capture Validation</div>
          <div class="arr">↓</div>
          <div class="wide-box"><span class="ref">(FD)</span> FD: Falsifiability Record (status: PENDING)<br>evaluationDueAt timestamp · content hash stored<br>grace window for unparseable timeframes</div>
        </div>
      </div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(FE)</span> FE: Background Evaluator — batch tick, max 200 records/tick</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(FF)</span> FF: Due Date Passed?</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div style="flex:1; font-size:7.5pt; text-align:center; font-weight:bold;">No → wait</div>
        <div style="flex:1; font-size:7.5pt; text-align:center; font-weight:bold;">Yes ↓</div>
      </div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(FG)</span> FG: Conservative Honesty Contract<br>Resolve: HELD | FALSIFIED | INCONCLUSIVE<br>INCONCLUSIVE when no confirming/refuting signal<br>System avoids generating unsupported HELD or FALSIFIED resolutions</div>
      <div class="arr">↓</div>
      <div style="display:flex; gap:4px;">
        <div class="wide-box" style="flex:1;"><span class="ref">(FH)</span> FH: Calibration Profile Updater</div>
        <div class="wide-box" style="flex:1;"><span class="ref">(FI)</span> FI: Accuracy Ledger<br>null rates ≠ 0 rates</div>
      </div>
    </div>
  </div>

  <div style="flex:1;">
    <div class="layer">
      <div class="layer-title">Attachment Processing Pipeline</div>
      <div class="wide-box"><span class="ref">(AA)</span> AA: Document Input — text, PDF, image</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AB)</span> AB: Deterministic Chunker<br>8,000 char chunks | 800 char overlap<br>7,200 char stride | max 500 chunks</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AC)</span> AC: Byte Range Tracking<br>byteRangeStart / byteRangeEnd (UTF-8)</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AD)</span> AD: BM25 Retrieval Engine<br>IDF corpus scoring · TF saturation-bounded · Length normalization</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AE)</span> AE: Token Budget Gate — 30% of model context max</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AF)</span> AF: Budget OK?</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div style="flex:1; font-size:7.5pt; text-align:center; font-weight:bold;">No → reduce chunks</div>
        <div style="flex:1; font-size:7.5pt; text-align:center; font-weight:bold;">Yes ↓</div>
      </div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AG)</span> AG: Top-N Chunks Injected into Context</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(AH)</span> AH: RETRIEVAL_FAILURE Audit — no silent fallback</div>
    </div>
  </div>

</div>
<div class="fig-label">FIG. 15 &nbsp;|&nbsp; Falsifiability Evaluation Layer &amp; Attachment Processing Pipeline</div>
</body></html>`;

const FIG_18 = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>${BASE_STYLE}
* { box-sizing: border-box; }
body { font-size: 7.5pt; margin: 0.4in; }
h1 { font-size: 10pt; }
.layer-title { font-size: 8.5pt; }
.wide-box { font-size: 7.5pt; margin: 2px 0; padding: 2px 4px; }
.ref { font-size: 6.5pt; }
.fig-label { font-size: 8pt; }
.arr { text-align:center; font-size:9pt; margin:1px 0; }
</style></head><body>
<h1>FIG. 18 — Non-Disclosure Layer, Semantic Verifier &amp; ECRE Conflict Engine</h1>

<div class="two-col" style="gap:8px; align-items:flex-start; margin-bottom:6px;">

  <div style="flex:1;">
    <div class="layer">
      <div class="layer-title">Non-Disclosure Layer (NDL)</div>
      <div class="wide-box"><span class="ref">(NA)</span> NA: AI Model Call Preparation</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(NB)</span> NB: Inject NDL Instruction Layer<br>
        Permitted: conclusion, confidence, validation outcome, conflict status, revision status, change conditions, input sufficiency<br>
        Prohibited: mechanism, phase names, internal labels, chain-of-thought</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(NC)</span> NC: Mandatory Abstraction Rule — mechanism → outcome language substitution</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(ND)</span> ND: Non-Reconstruction Standard — responses filtered to reduce architectural reconstruction risk</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(NE)</span> NE: Prompt Inspector<br>Protocol extraction detection · Self-reference detection · Recursive restart detection</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(NF)</span> NF: Extraction Attempt?</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div style="flex:1;">
          <div style="font-size:7pt; text-align:center; font-weight:bold;">No → Normal</div>
          <div class="wide-box"><span class="ref">(NH)</span> NH: Normal Execution with NDL Active</div>
        </div>
        <div style="flex:1;">
          <div style="font-size:7pt; text-align:center; font-weight:bold;">Yes</div>
          <div class="wide-box"><span class="ref">(NG)</span> NG: Meta-Handler — Redirect to permitted surface categories only</div>
        </div>
      </div>
    </div>
  </div>

  <div style="flex:1;">
    <div class="layer" style="margin-bottom:5px;">
      <div class="layer-title">Semantic Verifier (AI-Powered)</div>
      <div class="wide-box"><span class="ref">(SA)</span> SA: Current Phase Output</div>
      <div class="wide-box"><span class="ref">(SB)</span> SB: Prior Phase Outputs</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(SC)</span> SC: Entity Continuity Check (% prior entities in current)</div>
      <div class="wide-box"><span class="ref">(SD)</span> SD: Contradiction Detection (affirmation-negation pairs)</div>
      <div class="wide-box"><span class="ref">(SE)</span> SE: Tone Shift Detection (formal/casual marker density delta)</div>
      <div class="wide-box"><span class="ref">(SF)</span> SF: Composite Score: ≥0.7 pass | 0.4–0.7 degraded | &lt;0.4 fail</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(SG)</span> SG: AI Coherence Judge — Coherence 0–10 | Contradiction Y/N | Unsupported Inference Y/N</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(SI)</span> SI: Verdict: pass / repairable / major_failure</div>
    </div>

    <div class="layer">
      <div class="layer-title">ECRE Conflict Engine (5-Dimension)</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div class="wide-box" style="flex:1;"><span class="ref">(EA)</span> EA: Evidence Claim A</div>
        <div class="wide-box" style="flex:1;"><span class="ref">(EB)</span> EB: Evidence Claim B</div>
      </div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(EC)</span> EC: 5-Dimension Alignment Check<br>construct | population | temporal | artifact | measurement</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(ED)</span> ED: Conflict Classification<br>duplicate / mismatch / no_conflict / partial / strong / unresolved</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(EE)</span> EE: Strong Conflict?</div>
      <div style="display:flex; gap:4px; margin:2px 0;">
        <div style="flex:1; font-size:7pt; text-align:center; font-weight:bold;">No → record &amp; continue</div>
        <div style="flex:1; font-size:7pt; text-align:center; font-weight:bold;">Yes ↓</div>
      </div>
      <div class="wide-box"><span class="ref">(EF)</span> EF: Source Authority Hierarchy Lookup</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(EG)</span> EG: Winner/Loser — Adjusted Evidence Weights</div>
      <div class="arr">↓</div>
      <div class="wide-box"><span class="ref">(EH)</span> EH: Memory Effect: memory_blocked / quarantined / allowed</div>
    </div>
  </div>

</div>
<div class="fig-label">FIG. 18 &nbsp;|&nbsp; Non-Disclosure Layer, Semantic Verifier &amp; ECRE Conflict Engine</div>
</body></html>`;

// ─── WHICH FIGURES TO REBUILD ────────────────────────────────────────────────
const REBUILDS = {
  FIG_01: FIG_01,
  FIG_02: FIG_02,
  FIG_03: FIG_03,
  FIG_04: FIG_04,
  FIG_05: FIG_05,
  FIG_06: FIG_06,
  FIG_07: FIG_07,
  FIG_08: FIG_08,
  FIG_09: FIG_09,
  FIG_10: FIG_10,
  FIG_11: FIG_11,
  FIG_12: FIG_12,
  FIG_13: FIG_13,
  FIG_14: FIG_14,
  FIG_15: FIG_15,
  FIG_16: FIG_16,
  FIG_17: FIG_17,
  FIG_18: FIG_18,
  FIG_19: FIG_19,
  FIG_20: FIG_20,
  FIG_21: FIG_21,
  FIG_22: FIG_22,
};

// ─── MAIN ────────────────────────────────────────────────────────────────────
async function main() {
  if (existsSync(TMP)) await rm(TMP, { recursive: true });
  await mkdir(TMP, { recursive: true });

  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  console.log('Rebuilding affected figures...');
  for (const [name, html] of Object.entries(REBUILDS)) {
    const htmlPath = path.join(TMP, `${name}.html`);
    const pdfPath = path.join(FORMAL_PDF, `${name}.pdf`);
    await writeFile(htmlPath, html, 'utf8');

    const page = await browser.newPage();
    await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' });
    await page.pdf({
      path: pdfPath,
      format: 'Letter',
      printBackground: false,
      margin: { top: '0.5in', bottom: '0.5in', left: '0.5in', right: '0.5in' },
    });
    await page.close();
    console.log(`  ✓ ${name}.pdf rebuilt`);
  }

  await browser.close();

  // ── Reassemble combined drawings PDF ──────────────────────────────────────
  console.log('Reassembling combined drawings PDF...');
  const ORDER = [
    'FIG_01','FIG_02','FIG_03','FIG_04','FIG_05','FIG_06','FIG_07','FIG_08',
    'FIG_09','FIG_10','FIG_11','FIG_12','FIG_13','FIG_14','FIG_15','FIG_16',
    'FIG_17','FIG_18','FIG_19','FIG_20','FIG_21','FIG_22',
  ];
  const inputs = ORDER.map(f => path.join(FORMAL_PDF, `${f}.pdf`)).filter(f => existsSync(f));
  const result = spawnSync('pdfunite', [...inputs, OUT_COMBINED], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('pdfunite failed');
  console.log(`  ✓ Combined drawings PDF: ${OUT_COMBINED}`);

  // ── Verify no forbidden strings survive ───────────────────────────────────
  console.log('Verifying forbidden strings removed from rebuilt figures...');
  const forbidden = [
    'React/Vite', 'Express.js', 'Drizzle ORM',
    'ALL further writes', 'NEVER persisted', 'NEVER written', 'NEVER Written',
    'no layer may be skipped', 'Immutably Closed',
    'IDENTICAL Outcome', 'Deterministic Re-run',
    '≥ 0.72', '≥ 0.85', '≤ 0.30',
    'Hard enforcement on fail', '2109 Hard Enforcement',
    'prevents ALL further writes',
    'impossible to produce',
    'not logged, stored, or persisted anywhere',
  ];
  let passed = true;
  for (const [name] of Object.entries(REBUILDS)) {
    const pdfPath = path.join(FORMAL_PDF, `${name}.pdf`);
    const r = spawnSync('pdftotext', [pdfPath, '-'], { encoding: 'utf8' });
    const text = r.stdout || '';
    for (const phrase of forbidden) {
      if (text.includes(phrase)) {
        console.error(`  FAIL: "${phrase}" found in ${name}.pdf`);
        passed = false;
      }
    }
  }
  if (passed) console.log('  ✓ All forbidden strings cleared');

  await rm(TMP, { recursive: true });
  console.log('Done.');
}

main().catch(e => { console.error(e); process.exit(1); });
