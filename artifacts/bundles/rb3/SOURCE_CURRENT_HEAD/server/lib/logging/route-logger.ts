import type { Request } from "express";

export type LogLevel = "info" | "warn" | "error" | "debug";

export interface RouteLogContext {
  route?: string;
  method?: string;
  sessionId?: number | string;
  status?: number;
  durationMs?: number;
  [key: string]: unknown;
}

const LEVEL_TAG: Record<LogLevel, string> = {
  info: "INFO",
  warn: "WARN",
  error: "ERROR",
  debug: "DEBUG",
};

function format(level: LogLevel, msg: string, ctx?: RouteLogContext): string {
  const tag = `[ROUTE:${LEVEL_TAG[level]}]`;
  if (!ctx || Object.keys(ctx).length === 0) return `${tag} ${msg}`;
  const ctxStr = Object.entries(ctx)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(" ");
  return `${tag} ${msg} :: ${ctxStr}`;
}

export function logRoute(level: LogLevel, msg: string, ctx?: RouteLogContext): void {
  const line = format(level, msg, ctx);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function logRouteError(req: Request, err: unknown, label?: string, extra?: RouteLogContext): void {
  const message = err instanceof Error ? err.message : String(err);
  logRoute("error", `${label ? `[${label}] ` : ""}${message}`, {
    method: req.method,
    route: req.path,
    ...extra,
  });
}
