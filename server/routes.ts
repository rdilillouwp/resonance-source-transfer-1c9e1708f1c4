import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { api } from "@shared/routes";
import { z } from "zod";
import OpenAI from "openai";

const openai = new OpenAI({
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
});

async function seedDatabase() {
  const protocols = await storage.getProtocols();
  if (protocols.length === 0) {
    await storage.createProtocol({
      name: "Urban Wolf / RESONANCE",
      version: "1.1",
      description: "Final Structural Master (Sellable Edition) with strict enforcement.",
      definition: {
        phases: [
          {
            id: "phase_1",
            name: "Literal Observation",
            promptTemplate: "Analyze the uploaded image/text for literal elements. Do NOT summarize. Do NOT analyze symbolic meaning yet. Provide Foreground, Midground, Background analysis.",
            requiredHeadings: ["Foreground", "Midground", "Background"],
            forbiddenPatterns: ["symbolize", "means", "represents", "in conclusion"],
            retryLimit: 3
          },
          {
            id: "phase_2",
            name: "Symbolic Interpretation",
            promptTemplate: "Analyze the symbolism based on Phase 1 observation. Identify irony, nostalgia, queer coding, protest, and visual metaphor.",
            requiredHeadings: ["Irony", "Visual Metaphor"],
            forbiddenPatterns: ["in conclusion"],
            retryLimit: 3
          }
        ]
      }
    });
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  app.get(api.protocols.list.path, async (req, res) => {
    const protocols = await storage.getProtocols();
    res.json(protocols);
  });

  app.get(api.protocols.get.path, async (req, res) => {
    const protocol = await storage.getProtocol(Number(req.params.id));
    if (!protocol) {
      return res.status(404).json({ message: "Protocol not found" });
    }
    res.json(protocol);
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
          field: err.errors[0].path.join('.'),
        });
      }
      throw err;
    }
  });

  app.get(api.sessions.list.path, async (req, res) => {
    const sessions = await storage.getSessions();
    res.json(sessions);
  });

  app.get(api.sessions.get.path, async (req, res) => {
    const session = await storage.getSession(Number(req.params.id));
    if (!session) {
      return res.status(404).json({ message: "Session not found" });
    }
    res.json(session);
  });

  app.post(api.sessions.create.path, async (req, res) => {
    try {
      const input = api.sessions.create.input.parse(req.body);
      const session = await storage.createSession(input);
      res.status(201).json(session);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({
          message: err.errors[0].message,
          field: err.errors[0].path.join('.'),
        });
      }
      throw err;
    }
  });

  app.post(api.sessions.execute.path, async (req, res) => {
    try {
      const session = await storage.getSession(Number(req.params.id));
      if (!session) {
        return res.status(404).json({ message: "Session not found" });
      }
      
      const protocol = await storage.getProtocol(session.protocolId);
      if (!protocol) {
        return res.status(404).json({ message: "Protocol not found" });
      }

      const phases = (protocol.definition as any).phases || [];
      const currentPhase = phases[session.currentPhaseIndex];
      
      if (!currentPhase) {
        return res.status(400).json({ message: "No more phases to execute" });
      }

      if (session.status === "hardlocked") {
         return res.status(400).json({ message: "Session is hardlocked." });
      }

      // Create phase execution record
      const phaseExec = await storage.createPhaseExecution({
        sessionId: session.id,
        phaseId: currentPhase.id,
        status: "pending",
        retries: 0
      });

      // Simple execution logic using OpenAI (gpt-5.1)
      const inputParams = req.body.input || "Proceed with phase.";
      
      const prompt = `PROTOCOL ENGINE RUNTIME:
Phase: ${currentPhase.name}
Instructions: ${currentPhase.promptTemplate}
User Input: ${inputParams}

You must strictly adhere to the instructions.`;

      let output = "";
      let status = "passed";
      let details: any = {};
      
      try {
        const response = await openai.chat.completions.create({
          model: "gpt-5.1",
          messages: [{ role: "user", content: prompt }]
        });
        output = response.choices[0].message.content || "";
        
        // Simple deterministic validation
        let failedValidations = [];
        for (const heading of currentPhase.requiredHeadings || []) {
          if (!output.includes(heading)) failedValidations.push(`Missing heading: ${heading}`);
        }
        for (const pattern of currentPhase.forbiddenPatterns || []) {
          if (output.toLowerCase().includes(pattern.toLowerCase())) failedValidations.push(`Forbidden pattern detected: ${pattern}`);
        }
        
        if (failedValidations.length > 0) {
          status = "hardlocked";
          details = { failedValidations };
        } else {
          status = "passed";
        }
        
      } catch (e: any) {
        output = e.message;
        status = "hardlocked";
        details = { error: e.message };
      }

      const updatedExec = await storage.updatePhaseExecution(phaseExec.id, status, 0);
      
      const nextPhaseIndex = status === "passed" ? session.currentPhaseIndex + 1 : session.currentPhaseIndex;
      const sessionStatus = status === "hardlocked" ? "hardlocked" : (nextPhaseIndex >= phases.length ? "completed" : "in_progress");
      
      const updatedSession = await storage.updateSessionStatus(session.id, sessionStatus, nextPhaseIndex);

      const log = await storage.createAuditLog({
        sessionId: session.id,
        phaseExecutionId: phaseExec.id,
        action: "api_call",
        prompt,
        output,
        details
      });

      res.status(200).json({
        session: updatedSession,
        phaseExecution: updatedExec,
        logs: [log]
      });

    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get(api.logs.list.path, async (req, res) => {
    let sessionId = req.query.sessionId ? Number(req.query.sessionId) : undefined;
    const logs = await storage.getAuditLogs(sessionId);
    res.json(logs);
  });

  seedDatabase().catch(console.error);

  return httpServer;
}