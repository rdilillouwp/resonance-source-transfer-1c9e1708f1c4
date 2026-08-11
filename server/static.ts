import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "node:url";
import {
  buildShareOgMetaForVerificationId,
  extractVerificationIdFromPath,
  injectShareMetaIntoHtml,
} from "./lib/share-og-tags";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));

export function serveStatic(app: Express) {
  const distPath = path.resolve(moduleDirectory, "public");
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  app.use(express.static(distPath));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Task #766: inject OG meta tags for /v/:verificationId before falling back
  // to the SPA shell so social previews look right in chat apps.
  app.get(/^\/v\/[A-Za-z0-9_-]{10,128}\/?$/, async (req, res, next) => {
    try {
      const verificationId = extractVerificationIdFromPath(req.path);
      if (!verificationId) return next();
      const indexHtml = await fs.promises.readFile(path.resolve(distPath, "index.html"), "utf-8");
      const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "http";
      const host = (req.headers["x-forwarded-host"] as string) || req.headers.host;
      const publicBaseUrl = host ? `${proto}://${host}` : undefined;
      const { metaHtml, robotsHtml } = await buildShareOgMetaForVerificationId(verificationId, { publicBaseUrl });
      const out = injectShareMetaIntoHtml(indexHtml, metaHtml, robotsHtml);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(200).end(out);
    } catch (err) {
      console.error("[SHARE-OG] Failed to inject OG meta:", err);
      next();
    }
  });

  app.use((_req, res) => {
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
