import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import { eq } from "drizzle-orm";
import { createServer, type Server } from "http";
import supertest from "supertest";

import { registerRoutes } from "../../server/routes";
import { db } from "../../server/db";
import { storage } from "../../server/storage";
import { inviteCodes, userSessions } from "@shared/schema";

let server: Server;
let inviteCodeId = 0;
let userSessionId = 0;
let inviteCode = "";
let token = "";

describe("/api/public/token-info", () => {
  beforeAll(async () => {
    const app = express();
    app.set("trust proxy", 1);
    app.use(express.json({ limit: "15mb" }));
    app.use(express.urlencoded({ extended: false }));

    const httpServer = createServer(app);
    await registerRoutes(httpServer, app);
    server = httpServer;
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const invite = await storage.createInviteCode(`token-info-${suffix}`, 2);
    inviteCodeId = invite.id;
    inviteCode = invite.code;

    const redeemed = await storage.redeemInviteCode(inviteCode);
    if (!redeemed?.token) {
      throw new Error("Could not create a session token for token-info contract coverage.");
    }
    token = redeemed.token;

    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) {
      throw new Error("Redeemed token did not produce a user session.");
    }
    userSessionId = userSession.id;
  });

  afterAll(async () => {
    if (userSessionId) {
      await db.delete(userSessions).where(eq(userSessions.id, userSessionId));
    }
    if (inviteCodeId) {
      await db.delete(inviteCodes).where(eq(inviteCodes.id, inviteCodeId));
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("returns an unauthenticated response instead of an internal error without a token", async () => {
    const response = await supertest(server).get("/api/public/token-info");

    expect(response.status).toBe(401);
    expect(response.body.message).toMatch(/access token required/i);
    expect(response.body.message).not.toMatch(/internal server error/i);
  });

  it("returns the invite information for a valid session token", async () => {
    const response = await supertest(server)
      .get("/api/public/token-info")
      .set("x-session-token", token);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      isAdmin: false,
      inviteCode,
      maxUses: 2,
    });
    expect(response.body.remainingUses).toBeGreaterThanOrEqual(0);
  });
});