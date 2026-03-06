import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { api } from "@shared/routes";
import { z } from "zod";
import { readFileSync } from "fs";
import { join } from "path";
import { advanceSession } from "./lib/runtime/phase-controller";
import { logSessionEvent } from "./lib/runtime/audit-logger";
import { callModel } from "./lib/runtime/providers";
import { createHash } from "crypto";

// In-memory session store: standard AI output + input for proof hashing (ephemeral)
const sessionStore = new Map<number, { output: string; loading: boolean; error?: string; input: string }>();

// In-memory benchmark store: tracks sessions per provider run (ephemeral)
const benchmarkStore = new Map<string, { input: string; sessionIds: Record<string, number> }>();

// Compute deterministic integrity score from execution results
function computeIntegrityScore(
  status: "running" | "completed" | "hardlocked",
  totalRetries: number,
  completedCount: number
): number {
  if (status === "hardlocked") return 0;
  if (status === "running") return Math.floor((completedCount / 21) * 70);
  if (totalRetries === 0) return 100;
  if (totalRetries === 1) return 94;
  if (totalRetries === 2) return 88;
  if (totalRetries <= 4) return 80;
  return Math.max(70, 100 - totalRetries * 4);
}

// Build execution proof object from session data (no protocol internals exposed)
function buildProof(
  sessionId: number,
  providerName: string,
  status: "running" | "completed" | "hardlocked",
  totalRetries: number,
  completedPhases: number[],
  input: string
) {
  const integrityScore = computeIntegrityScore(status, totalRetries, completedPhases.length);
  const inputHash = createHash("sha256").update(input || "").digest("hex").slice(0, 16);
  const execData = `${sessionId}:${completedPhases.join(",")}:${totalRetries}:${status}`;
  const executionHash = createHash("sha256").update(execData).digest("hex").slice(0, 16);
  return {
    runId: `RUN-${sessionId.toString().padStart(5, "0")}`,
    protocolVersion: "1.1",
    provider: providerName,
    retriesApplied: totalRetries,
    hardlocks: status === "hardlocked" ? 1 : 0,
    integrityScore,
    inputHash,
    executionHash,
    validationResult: status === "completed" ? ("CERTIFIED" as const) : ("BLOCKED" as const),
  };
}

// Load protocol definition from JSON files
function loadProtocolDefinition() {
  const phasesPath = join(process.cwd(), "protocol/generated/protocol.phases.json");
  const metadataPath = join(process.cwd(), "protocol/generated/protocol.metadata.json");
  const phasesData = JSON.parse(readFileSync(phasesPath, "utf-8"));
  const metadata = JSON.parse(readFileSync(metadataPath, "utf-8"));
  return {
    metadata,
    phases: phasesData.phases,
  };
}

async function seedDatabase() {
  const protocols = await storage.getProtocols();
  if (protocols.length === 0) {
    const protocolDef = loadProtocolDefinition();
    await storage.createProtocol({
      name: protocolDef.metadata.name,
      version: protocolDef.metadata.version,
      description: `${protocolDef.metadata.codename}. ${protocolDef.metadata.description}`,
      definition: {
        phases: protocolDef.phases,
        metadata: protocolDef.metadata,
      },
    });
    console.log("[RESONANCE] Protocol seeded:", protocolDef.metadata.name, protocolDef.metadata.version);
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // --- PROTOCOLS ---
  app.get(api.protocols.list.path, async (req, res) => {
    try {
      const protocols = await storage.getProtocols();
      res.json(protocols);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get(api.protocols.get.path, async (req, res) => {
    try {
      const protocol = await storage.getProtocol(Number(req.params.id));
      if (!protocol) {
        return res.status(404).json({ message: "Protocol not found" });
      }
      res.json(protocol);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post(api.protocols.create.path, async (req, res) => {
    try {
      const input = api.protocols.create.input.parse(req.body);
      const protocol = await storage.createProtocol(input);
      res.status(201).json(protocol);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          message: err.errors[0].message,
          field: err.errors[0].path.join("."),
        });
      }
      throw err;
    }
  });

  // --- SESSIONS ---
  app.get(api.sessions.list.path, async (req, res) => {
    try {
      const sessions = await storage.getSessions();
      res.json(sessions);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get(api.sessions.get.path, async (req, res) => {
    try {
      const session = await storage.getSession(Number(req.params.id));
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      res.json(session);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post(api.sessions.create.path, async (req, res) => {
    try {
      const input = api.sessions.create.input.parse(req.body);
      const session = await storage.createSession(input);

      await logSessionEvent(session.id, "session_created", {
        protocolId: session.protocolId,
        provider: session.provider,
        section0: "ACTIVE",
        protocol: "Urban Wolf / RESONANCE v1.1",
      });

      res.status(201).json(session);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          message: err.errors[0].message,
          field: err.errors[0].path.join("."),
        });
      }
      throw err;
    }
  });

  // --- SESSION EXECUTION ---
  app.post(api.sessions.execute.path, async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const protocol = await storage.getProtocol(session.protocolId);
      if (!protocol) {
        return res.status(404).json({ message: "Protocol not found" });
      }

      if (session.status === "hardlocked") {
        return res.status(400).json({
          message: "Session is HARDLOCKED. Manual review required. No further execution permitted.",
          hardlocked: true,
        });
      }

      if (session.status === "completed") {
        return res.status(400).json({
          message: "Session is already completed.",
          completed: true,
        });
      }

      const userInput = req.body.input || "Proceed with phase execution. Apply all protocol requirements.";
      const provider = session.provider.toLowerCase().includes("anthropic") ? "anthropic"
        : session.provider.toLowerCase().includes("gemini") ? "gemini"
          : "openai";

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      // Use the runtime phase controller
      const controllerResult = await advanceSession(sessionId, protocolDef, userInput, provider);

      // Get updated session and latest log
      const updatedSession = await storage.getSession(sessionId);
      const recentLogs = await storage.getAuditLogs(sessionId);
      const latestLog = recentLogs[0];

      // Find the most recent phase execution
      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const latestExecution = phaseExecutions[0];

      res.status(200).json({
        session: updatedSession,
        phaseExecution: latestExecution,
        logs: recentLogs.slice(0, 5),
        controllerResult: {
          success: controllerResult.success,
          hardlocked: controllerResult.hardlocked,
          hardlockReason: controllerResult.hardlockReason,
          sessionComplete: controllerResult.sessionComplete,
          nextPhaseIndex: controllerResult.nextPhaseIndex,
          message: controllerResult.message,
          phaseResult: controllerResult.result
            ? {
                phaseId: controllerResult.result.phaseId,
                phaseName: controllerResult.result.phaseName,
                status: controllerResult.result.status,
                retries: controllerResult.result.retries,
                output: controllerResult.result.output,
                validatorResults: controllerResult.result.validatorResults,
              }
            : null,
        },
      });
    } catch (err: any) {
      console.error("[RESONANCE] Execution error:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // --- AUDIT LOGS ---
  app.get(api.logs.list.path, async (req, res) => {
    try {
      const sessionId = req.query.sessionId ? Number(req.query.sessionId) : undefined;
      const logs = await storage.getAuditLogs(sessionId);
      res.json(logs);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- PHASE EXECUTIONS ---
  app.get("/api/sessions/:id/phases", async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      const phases = await storage.getPhaseExecutions(sessionId);
      res.json(phases);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- IN-MEMORY STORE FOR STANDARD AI OUTPUTS ---
  // (ephemeral — display only, not persisted)

  // --- ADMIN AUTHENTICATION ---
  app.post("/api/admin/auth", (req, res) => {
    const { password } = req.body;
    const adminPassword = process.env.ADMIN_PASSWORD || "resonance-admin";
    if (password === adminPassword) {
      res.json({ ok: true });
    } else {
      res.status(401).json({ message: "Invalid password" });
    }
  });

  // --- PUBLIC RUN (no internals exposed) ---
  app.post("/api/public/run", async (req, res) => {
    try {
      const { input, provider = "openai" } = req.body;
      if (!input?.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }

      const protocols = await storage.getProtocols();
      if (!protocols.length) {
        return res.status(503).json({ message: "No protocol available" });
      }
      const protocol = protocols[0];

      const session = await storage.createSession({
        protocolId: protocol.id,
        provider,
      });

      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      // Mark standard output as loading, store input for proof hashing
      sessionStore.set(session.id, { output: "", loading: true, input });

      // Background: standard AI call (simple, no protocol)
      (async () => {
        try {
          const callResult = await callModel({
            provider: "openai",
            messages: [
              {
                role: "system",
                content: "You are a helpful AI assistant. Provide a direct, helpful response to the user's input.",
              },
              {
                role: "user",
                content: input,
              },
            ],
            maxTokens: 1024,
          });
          sessionStore.set(session.id, { output: callResult.output, loading: false, input });
        } catch (err: any) {
          sessionStore.set(session.id, { output: "", loading: false, error: "Standard AI response unavailable.", input });
        }
      })();

      // Background: full protocol execution — all phases sequentially
      (async () => {
        try {
          const totalPhases = protocolDef.definition.phases?.length || 21;
          for (let i = 0; i < totalPhases; i++) {
            const currentSession = await storage.getSession(session.id);
            if (!currentSession || currentSession.status === "hardlocked" || currentSession.status === "completed") {
              break;
            }
            await advanceSession(session.id, protocolDef, input, provider);
          }
        } catch (err) {
          console.error("[PUBLIC RUN] Background execution error:", err);
        }
      })();

      res.json({ sessionId: session.id });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- PUBLIC STATUS (sanitized — no internals) ---
  app.get("/api/public/status/:id", async (req, res) => {
    try {
      const sessionId = Number(req.params.id);
      const session = await storage.getSession(sessionId);
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }

      const phaseExecutions = await storage.getPhaseExecutions(sessionId);
      const passedPhases = phaseExecutions.filter(pe => pe.status === "passed");
      const retriedPhases = phaseExecutions.filter(pe => pe.retries > 0);
      const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);

      const completedPhases = passedPhases
        .map(pe => {
          const match = pe.phaseId.match(/\d+/);
          return match ? parseInt(match[0]) : 0;
        })
        .filter(n => n > 0)
        .sort((a, b) => a - b);

      const completedCount = completedPhases.length;
      const totalPhases = 21;
      const currentPhase = session.currentPhaseIndex;

      let status: "running" | "completed" | "hardlocked" = "running";
      if (session.status === "completed") status = "completed";
      else if (session.status === "hardlocked") status = "hardlocked";

      // Derive timeline stages (behavioral view only — no internal phase names)
      type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock";
      const timeline: { name: string; state: StageState }[] = [
        { name: "Input Received", state: "complete" },
        {
          name: "Protocol Processing",
          state: completedCount >= 1 ? "complete" : "processing",
        },
        {
          name: "AI Generation",
          state: completedCount >= 5 ? "complete" : completedCount >= 1 ? "processing" : "pending",
        },
        {
          name: "Validation",
          state: status === "hardlocked" ? "hardlock"
            : totalRetries > 0 && completedCount < 10 ? "retry"
            : completedCount >= 10 ? "complete"
            : completedCount >= 1 ? "processing"
            : "pending",
        },
        {
          name: "Integrity Check",
          state: status === "hardlocked" ? "hardlock"
            : completedCount >= 18 ? "complete"
            : completedCount >= 10 ? "processing"
            : "pending",
        },
        {
          name: "Output Approval",
          state: status === "completed" ? "complete"
            : status === "hardlocked" ? "hardlock"
            : completedCount >= 18 ? "processing"
            : "pending",
        },
      ];

      // Get standard AI output and stored input (no protocol logic exposed)
      const cached = sessionStore.get(sessionId);
      const standardOutput = cached?.output || null;
      const standardLoading = cached?.loading ?? true;
      const storedInput = cached?.input || "";

      // Get protocol output (only when completed — use the LAST passed phase's output)
      let protocolOutput: string | null = null;
      if (status === "completed") {
        const logs = await storage.getAuditLogs(sessionId);
        const passedLogs = logs.filter(l => l.action === "phase_passed" && l.output);
        const lastPassedLog = passedLogs[passedLogs.length - 1];
        if (lastPassedLog?.output) {
          protocolOutput = lastPassedLog.output.slice(0, 3000);
        }
      }

      // Compute integrity score and execution proof
      const integrityScore = computeIntegrityScore(status, totalRetries, completedCount);
      const proof = buildProof(sessionId, session.provider, status, totalRetries, completedPhases, storedInput);

      res.json({
        status,
        currentPhase,
        totalPhases,
        completedPhases,
        completedCount,
        totalRetries,
        hasRetried: totalRetries > 0,
        timeline,
        standardOutput,
        standardLoading,
        protocolOutput,
        integrityScore,
        proof,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- BENCHMARK MODE: run all providers through same protocol runtime ---
  app.post("/api/public/benchmark", async (req, res) => {
    try {
      const { input } = req.body;
      if (!input?.trim()) {
        return res.status(400).json({ message: "Input is required" });
      }

      const protocols = await storage.getProtocols();
      if (!protocols.length) {
        return res.status(503).json({ message: "No protocol available" });
      }
      const protocol = protocols[0];
      const protocolDef = {
        id: protocol.id,
        name: protocol.name,
        version: protocol.version,
        definition: protocol.definition as { phases: any[] },
      };

      const BENCHMARK_PROVIDERS = ["openai", "anthropic", "gemini"];
      const sessionIds: Record<string, number> = {};

      // Create one session per provider
      for (const prov of BENCHMARK_PROVIDERS) {
        const session = await storage.createSession({ protocolId: protocol.id, provider: prov });
        sessionIds[prov] = session.id;
      }

      const benchmarkId = createHash("sha256")
        .update(`${Date.now()}-${Object.values(sessionIds).join(",")}`)
        .digest("hex")
        .slice(0, 12);

      benchmarkStore.set(benchmarkId, { input, sessionIds });

      // Run all 3 protocols in parallel background tasks
      for (const prov of BENCHMARK_PROVIDERS) {
        const sid = sessionIds[prov];
        (async () => {
          try {
            const totalPhases = protocolDef.definition.phases?.length || 21;
            for (let i = 0; i < totalPhases; i++) {
              const currentSession = await storage.getSession(sid);
              if (!currentSession || currentSession.status === "hardlocked" || currentSession.status === "completed") {
                break;
              }
              await advanceSession(sid, protocolDef, input, prov);
            }
          } catch (err) {
            console.error(`[BENCHMARK] Provider ${prov} error:`, err);
          }
        })();
      }

      res.json({ benchmarkId, sessionIds });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- BENCHMARK STATUS ---
  app.get("/api/public/benchmark/:id", async (req, res) => {
    try {
      const bench = benchmarkStore.get(req.params.id);
      if (!bench) {
        return res.status(404).json({ message: "Benchmark not found" });
      }

      const results = [];
      for (const [prov, sid] of Object.entries(bench.sessionIds)) {
        const session = await storage.getSession(sid);
        if (!session) {
          results.push({ provider: prov, status: "pending", retries: 0, hardlocks: 0, integrityScore: 0, validation: "PENDING" });
          continue;
        }

        const phaseExecutions = await storage.getPhaseExecutions(sid);
        const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
        const completedCount = phaseExecutions.filter(pe => pe.status === "passed").length;

        let sessionStatus: "running" | "completed" | "hardlocked" = "running";
        if (session.status === "completed") sessionStatus = "completed";
        else if (session.status === "hardlocked") sessionStatus = "hardlocked";

        const hardlocks = sessionStatus === "hardlocked" ? 1 : 0;
        const integrityScore = computeIntegrityScore(sessionStatus, totalRetries, completedCount);
        const validation =
          sessionStatus === "completed" ? "PASS" :
          sessionStatus === "hardlocked" ? "FAIL" :
          "RUNNING";

        results.push({ provider: prov, status: sessionStatus, retries: totalRetries, hardlocks, integrityScore, validation, completedCount });
      }

      const allDone = results.every(r => r.status === "completed" || r.status === "hardlocked");
      res.json({ benchmarkId: req.params.id, results, allDone });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- SYSTEM STATUS ---
  app.get("/api/system/status", async (_req, res) => {
    try {
      const protocols = await storage.getProtocols();
      const sessions = await storage.getSessions();
      const logs = await storage.getAuditLogs();

      res.json({
        status: "operational",
        version: "1.1",
        section0: "ENFORCED",
        providers: {
          openai: "ACTIVE",
          anthropic: "STUBBED",
          gemini: "STUBBED",
        },
        stats: {
          protocols: protocols.length,
          sessions: sessions.length,
          totalLogs: logs.length,
          activeSessions: sessions.filter(s => s.status === "in_progress").length,
          hardlockedSessions: sessions.filter(s => s.status === "hardlocked").length,
          completedSessions: sessions.filter(s => s.status === "completed").length,
        },
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  seedDatabase().catch(console.error);

  return httpServer;
}
