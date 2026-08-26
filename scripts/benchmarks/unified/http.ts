import * as http from "node:http";
import * as https from "node:https";

export interface JsonResponse<T = unknown> {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: T;
}

export async function requestJson<T = unknown>(options: {
  url: string;
  method?: "GET" | "POST";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<JsonResponse<T>> {
  const method = options.method ?? "GET";
  const url = new URL(options.url);
  const bodyText = options.body === undefined ? null : JSON.stringify(options.body);
  return new Promise<JsonResponse<T>>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(options.signal.reason instanceof Error ? options.signal.reason : new Error("request aborted"));
      return;
    }
    const transport = url.protocol === "https:" ? https : http;
    const request = transport.request(
      {
        hostname: url.hostname,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          Accept: "application/json",
          ...(bodyText !== null
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(bodyText),
              }
            : {}),
          ...(options.headers ?? {}),
        },
      },
      (response: http.IncomingMessage) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += chunk;
        });
        response.on("end", () => {
          let parsed: unknown = null;
          if (text.trim().length > 0) {
            try {
              parsed = JSON.parse(text);
            } catch {
              reject(new Error(`Non-JSON response (${response.statusCode ?? 0}): ${text.slice(0, 500)}`));
              return;
            }
          }
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: parsed as T,
          });
        });
      },
    );
    const onAbort = () => request.destroy(
      options.signal?.reason instanceof Error ? options.signal.reason : new Error("request aborted"),
    );
    options.signal?.addEventListener("abort", onAbort, { once: true });
    request.on("error", reject);
    request.on("close", () => options.signal?.removeEventListener("abort", onAbort));
    if (bodyText !== null) request.write(bodyText);
    request.end();
  });
}

export function getSetCookies(headers: http.IncomingHttpHeaders): string[] {
  const raw = headers["set-cookie"] ?? [];
  return Array.isArray(raw) ? raw : [raw];
}

export function cookieValue(setCookies: readonly string[], name: string): string | null {
  for (const raw of setCookies) {
    const match = raw.match(new RegExp(`(?:^|;\\s*)${escapeRegExp(name)}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

export function joinUrl(baseUrl: string, path: string): string {
  return new URL(path, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).toString();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
