import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { registerRoutes } from "../../server/routes";
import type { AuditLog, PaypalWebhookEvent } from "../../shared/schema";

vi.mock("../../server/lib/paypal-service", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/paypal-service")>();
  return {
    ...original,
    verifyWebhookSignature: vi.fn(),
  };
});

const PAYPAL_HEADERS = {
  "paypal-auth-algo": "SHA256withRSA",
  "paypal-cert-url": "https://api.paypal.com/v1/notifications/certs/test",
  "paypal-transmission-id": "test-transmission-id",
  "paypal-transmission-sig": "test-sig",
  "paypal-transmission-time": new Date().toISOString(),
};

const mockAuditLog: AuditLog = {
  id: 1,
  sessionId: null,
  phaseExecutionId: null,
  action: "test",
  prompt: null,
  output: null,
  details: null,
  createdAt: new Date(),
};

const mockWebhookEvent: PaypalWebhookEvent = {
  id: 1,
  eventId: "EVT-TEST-001",
  eventType: "BILLING.SUBSCRIPTION.ACTIVATED",
  processed: false,
  createdAt: new Date(),
};

let server: Server;
let request: supertest.Agent;
let upsertSpy: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  const { storage } = await import("../storage");
  vi.spyOn(storage, "createAuditLog").mockResolvedValue(mockAuditLog);
  upsertSpy = vi.spyOn(storage, "upsertPaypalWebhookEvent").mockResolvedValue({
    row: mockWebhookEvent,
    isNew: true,
  });
  vi.spyOn(storage, "markPaypalWebhookEventProcessed").mockResolvedValue(undefined);
  vi.spyOn(storage, "listPaypalCustomers").mockResolvedValue([]);
  vi.spyOn(storage, "getPaypalCustomerByPayerId").mockResolvedValue(null);
  vi.spyOn(storage, "getPaypalWebhookEvent").mockResolvedValue(mockWebhookEvent);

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
  vi.restoreAllMocks();
});

describe("PayPal webhook signature verification", () => {
  it("rejects a webhook request when signature verification fails (returns 400)", async () => {
    const { verifyWebhookSignature } = await import("../lib/paypal-service");
    vi.mocked(verifyWebhookSignature).mockResolvedValueOnce(false);
    upsertSpy.mockClear();

    const payload = JSON.stringify({
      id: "EVT-UNSIGNED-001",
      event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
      resource: {},
    });

    const res = await request
      .post("/v1/webhooks/paypal")
      .set("Content-Type", "application/json")
      .set(PAYPAL_HEADERS)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid webhook signature");
    expect(verifyWebhookSignature).toHaveBeenCalled();
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it("accepts and processes a correctly verified webhook request (returns 200 and persists event)", async () => {
    const { verifyWebhookSignature } = await import("../lib/paypal-service");
    vi.mocked(verifyWebhookSignature).mockResolvedValueOnce(true);
    upsertSpy.mockResolvedValueOnce({ row: { ...mockWebhookEvent, eventId: "EVT-SIGNED-001" }, isNew: true });

    const eventId = `EVT-SIGNED-${Date.now()}`;
    const signedEvent: PaypalWebhookEvent = { ...mockWebhookEvent, eventId };
    upsertSpy.mockResolvedValueOnce({ row: signedEvent, isNew: true });
    const { storage } = await import("../storage");
    vi.mocked(storage.getPaypalWebhookEvent).mockResolvedValueOnce(signedEvent);

    const payload = JSON.stringify({
      id: eventId,
      event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
      resource: {
        id: "SUB-001",
        subscriber: { payer_id: "PAYER-001" },
      },
    });

    const res = await request
      .post("/v1/webhooks/paypal")
      .set("Content-Type", "application/json")
      .set(PAYPAL_HEADERS)
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
    expect(verifyWebhookSignature).toHaveBeenCalled();
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ eventId, eventType: "BILLING.SUBSCRIPTION.ACTIVATED" }),
    );
    const stored = await storage.getPaypalWebhookEvent(eventId);
    expect(stored).toBeDefined();
    expect(stored!.eventId).toBe(eventId);
    expect(stored!.eventType).toBe("BILLING.SUBSCRIPTION.ACTIVATED");
  });
});
