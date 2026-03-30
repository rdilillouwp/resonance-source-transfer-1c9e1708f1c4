import type { Request, Response, NextFunction } from "express";
import { validateNoAdminLeak, AdminDataLeakDetected, PublicSerializerBoundaryViolation, SynthesisAdminLeak } from "./validators";
import { ROUTE_INVENTORY } from "./route-inventory";

function normalizePathForMatching(path: string): string {
  const normalized = path
    .replace(/\/\d+/g, "/:id")
    .replace(/\/[a-f0-9-]{36}/g, "/:id")
    .replace(/\/[a-f0-9]{40,}/g, "/:token");

  const entry = ROUTE_INVENTORY.find(r => r.path === normalized);
  if (entry) return normalized;

  const segments = normalized.split("/");
  for (const route of ROUTE_INVENTORY) {
    const routeSegments = route.path.split("/");
    if (routeSegments.length !== segments.length) continue;
    let match = true;
    for (let i = 0; i < routeSegments.length; i++) {
      if (routeSegments[i].startsWith(":")) continue;
      if (routeSegments[i] !== segments[i]) { match = false; break; }
    }
    if (match) return route.path;
  }

  return normalized;
}

function isAdminOnlyRequest(method: string, path: string): boolean {
  if (path.startsWith("/api/admin/")) return true;

  const normalizedPath = normalizePathForMatching(path);
  const entry = ROUTE_INVENTORY.find(
    r => r.method === method.toUpperCase() && r.path === normalizedPath
  );
  return entry?.policy === "admin-only";
}

function isPublicDataRoute(method: string, path: string): boolean {
  const normalizedPath = normalizePathForMatching(path);
  const entry = ROUTE_INVENTORY.find(
    r => r.method === method.toUpperCase() && r.path === normalizedPath
  );
  return entry?.policy === "public-serialized";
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

  const isPublicData = isPublicDataRoute(req.method, req.path);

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
