import type { Request, Response, NextFunction } from "express";
import { validateNoAdminLeak, AdminDataLeakDetected, PublicSerializerBoundaryViolation, SynthesisAdminLeak } from "./validators";
import { findRouteInventoryEntry } from "./route-inventory";

const INVENTORY_REQUIRED_PREFIXES = ["/api/admin", "/api/sessions", "/api/public", "/v1"] as const;

function requiresInventoryEntry(path: string): boolean {
  return INVENTORY_REQUIRED_PREFIXES.some(prefix => path === prefix || path.startsWith(`${prefix}/`));
}

function isAdminOnlyRequest(method: string, path: string): boolean {
  if (path.startsWith("/api/admin/")) return true;
  return findRouteInventoryEntry(method, path)?.policy === "admin-only";
}

function isPublicDataRoute(method: string, path: string): boolean {
  return findRouteInventoryEntry(method, path)?.policy === "public-serialized";
}

export function adminCacheHeaders(_req: Request, res: Response, next: NextFunction): void {
  const isAdmin = isAdminOnlyRequest(_req.method, _req.path);

  if (isAdmin) {
    res.set("Cache-Control", "no-store");
  }

  const originalJson = res.json.bind(res);
  const originalSend = res.send.bind(res);

  res.json = function(body: unknown) {
    if (isAdmin) {
      res.set("Cache-Control", "no-store");
    }
    return originalJson(body);
  };

  res.send = function(body: unknown) {
    if (isAdmin) {
      res.set("Cache-Control", "no-store");
    }
    return originalSend(body);
  };

  next();
}

export function publicErrorNormalization(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  const isAdmin = isAdminOnlyRequest(_req.method, _req.path);

  if (isAdmin) {
    console.error(`[ADMIN-ERROR] ${_req.method} ${_req.path}:`, err);
    res.status(404).end();
    return;
  }

  if (err instanceof AdminDataLeakDetected || err instanceof PublicSerializerBoundaryViolation || err instanceof SynthesisAdminLeak) {
    console.error(`[SECURITY-ERROR] ${err.name}: ${err.message}`);
    res.status(500).json({ message: "An internal error occurred." });
    return;
  }

  console.error(`[ERROR] ${_req.method} ${_req.path}:`, err);

  res.status(500).json({ message: "An internal error occurred." });
}

export function publicResponseLeakGuard(req: Request, res: Response, next: NextFunction): void {
  const isAdmin = isAdminOnlyRequest(req.method, req.path);

  if (isAdmin) {
    next();
    return;
  }

  const inventoryEntry = findRouteInventoryEntry(req.method, req.path);
  if (!inventoryEntry && requiresInventoryEntry(req.path)) {
    console.error(`[LEAK-GUARD] Unmapped protected route blocked: ${req.method} ${req.path}`);
    res.status(500).json({ message: "An internal error occurred." });
    return;
  }

  const isPublicData = inventoryEntry?.policy === "public-serialized";

  if (!isPublicData) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  const originalSend = res.send.bind(res);

  res.json = function(body: unknown) {
    if (body && typeof body === "object") {
      try {
        const serialized = JSON.stringify(body);
        validateNoAdminLeak(serialized);
      } catch (e) {
        if (e instanceof AdminDataLeakDetected) {
          console.error(`[LEAK-GUARD] Admin data leak blocked on ${req.method} ${req.path}: ${e.message}`);
          res.status(500);
          return originalJson({ message: "An internal error occurred." });
        }
        throw e;
      }
    }
    return originalJson(body);
  };

  res.send = function(body: unknown) {
    if (typeof body === "string" && body.length > 0) {
      try {
        validateNoAdminLeak(body);
      } catch (e) {
        if (e instanceof AdminDataLeakDetected) {
          console.error(`[LEAK-GUARD] Admin data leak blocked on ${req.method} ${req.path} (send): ${e.message}`);
          res.status(500);
          return originalSend(JSON.stringify({ message: "An internal error occurred." }));
        }
        throw e;
      }
    }
    return originalSend(body);
  };

  next();
}
