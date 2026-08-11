export interface JsonHttpResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  setCookies: string[];
  json: T | null;
  text: string;
}

export async function fetchJson<T = unknown>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 30_000,
): Promise<JsonHttpResponse<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("readiness_http_timeout"), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let json: T | null = null;
    if (text.trim().length > 0) {
      try {
        json = JSON.parse(text) as T;
      } catch {
        json = null;
      }
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => { headers[key] = value; });
    const getSetCookie = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const setCookies = typeof getSetCookie === "function"
      ? getSetCookie.call(response.headers)
      : headers["set-cookie"]
        ? headers["set-cookie"].split(/,(?=[^;,]+=)/g)
        : [];
    return {
      status: response.status,
      ok: response.ok,
      headers,
      setCookies,
      json,
      text,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function cookieHeaderFromSetCookies(setCookies: readonly string[]): string | null {
  const pairs = setCookies
    .map((entry) => entry.split(";", 1)[0]?.trim())
    .filter((entry): entry is string => !!entry && entry.includes("="));
  return pairs.length > 0 ? pairs.join("; ") : null;
}

export function mergeCookieHeaders(...headers: Array<string | null | undefined>): string | null {
  const map = new Map<string, string>();
  for (const header of headers) {
    if (!header) continue;
    for (const part of header.split(";")) {
      const trimmed = part.trim();
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      map.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
    }
  }
  if (map.size === 0) return null;
  return Array.from(map.entries()).map(([key, value]) => `${key}=${value}`).join("; ");
}

export function readCookie(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) return trimmed.slice(name.length + 1);
  }
  return null;
}
