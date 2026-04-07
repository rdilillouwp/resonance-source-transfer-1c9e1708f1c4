import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes } from "../routes";
import { storage } from "../storage";

vi.mock("../lib/paypal-service", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/paypal-service")>();
  return {
    ...original,
    verifyWebhookSignature: vi.fn().mockResolvedValue(false),
  };
});

let server: Server;
let request: supertest.Agent;

const PAYPAL_HEADERS = {
  "paypal-auth-algo": "SHA256withRSA",
  "paypal-cert-url": "https://api.paypal.com/v1/notifications/certs/test",
  "paypal-transmission-id": "test-transmission-id",
  "paypal-transmission-sig": "test-sig",
  "paypal-transmission-time": new Date().toISOString(),
};

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);

  app.use((req: express.Request & { rawBody?: string }, _res, next) => {
    let data = "";
    req.on("data", (chunk) => { data += chunk; });
    req.on("end", () => {
      req.rawBody = data;
      next();
    });
  });

  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));

  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);

  await new Promise<void>((resolve) => {
    server = httpServer.listen(0, () => resolve());
  });

  request = supertest.agent(server);
}, 30000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("PayPal Webhook Signature Validation", () => {
  it("should reject webhook requests when signature verification fails (returns 400)", async () => {
    const { verifyWebhookSignature } = await import("../lib/paypal-service");
    vi.mocked(verifyWebhookSignature).mockResolvedValueOnce(false);

    const event = JSON.stringify({
      id: `WH-REJECT-${Date.now()}`,
      event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
      resource: { id: "I-REJECT-001", custom_id: "999999" },
    });

    const res = await request
      .post("/v1/webhooks/paypal")
      .set("Content-Type", "application/json")
      .set(PAYPAL_HEADERS)
      .send(event);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid webhook signature");
  });

  it("should accept and store a correctly signed webhook request (returns 200 and persists event)", async () => {
    const { verifyWebhookSignature } = await import("../lib/paypal-service");
    vi.mocked(verifyWebhookSignature).mockResolvedValueOnce(true);

    const eventId = `WH-ACCEPT-${Date.now()}`;
    const event = JSON.stringify({
      id: eventId,
      event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
      resource: { id: "I-ACCEPT-001", custom_id: "888888" },
    });

    const res = await request
      .post("/v1/webhooks/paypal")
      .set("Content-Type", "application/json")
      .set(PAYPAL_HEADERS)
      .send(event);

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);

    const stored = await storage.getPaypalWebhookEvent(eventId);
    expect(stored).toBeDefined();
    expect(stored!.eventId).toBe(eventId);
    expect(stored!.eventType).toBe("BILLING.SUBSCRIPTION.ACTIVATED");
  });
});
