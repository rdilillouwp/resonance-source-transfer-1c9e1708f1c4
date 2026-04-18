import { type Express } from "express";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import fs from "fs";
import path from "path";
import { nanoid } from "nanoid";
import {
  buildShareOgMetaForVerificationId,
  extractVerificationIdFromPath,
  injectShareMetaIntoHtml,
} from "./lib/share-og-tags";

const viteLogger = createLogger();

export async function setupVite(server: Server, app: Express) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server, path: "/vite-hmr" },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);

  app.use("/{*path}", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );
      let page = await vite.transformIndexHtml(url, template);

      // Task #766: inject OG meta tags for /v/:verificationId so the public
      // share URL previews cleanly in chat apps. The SPA still renders normally.
      const verificationId = extractVerificationIdFromPath(req.path);
      if (verificationId) {
        const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "http";
        const host = (req.headers["x-forwarded-host"] as string) || req.headers.host;
        const publicBaseUrl = host ? `${proto}://${host}` : undefined;
        const { metaHtml, robotsHtml } = await buildShareOgMetaForVerificationId(verificationId, { publicBaseUrl });
        page = injectShareMetaIntoHtml(page, metaHtml, robotsHtml);
      }
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}
