import { db } from "../../db";
import { ipIntelligence } from "@shared/schema";
import { eq } from "drizzle-orm";
import type { IpIntelligenceRecord } from "@shared/schema";

interface IpApiResponse {
  status: string;
  message?: string;
  country?: string;
  countryCode?: string;
  region?: string;
  regionName?: string;
  city?: string;
  zip?: string;
  lat?: number;
  lon?: number;
  timezone?: string;
  isp?: string;
  org?: string;
  as?: string;
  proxy?: boolean;
  hosting?: boolean;
  query?: string;
}

interface IpRecordInsertFields {
  city?: string | null;
  region?: string | null;
  country?: string | null;
  countryCode?: string | null;
  isp?: string | null;
  org?: string | null;
  asNumber?: string | null;
  timezone?: string | null;
  isVpn?: boolean;
  isProxy?: boolean;
  isHosting?: boolean;
  lat?: string | null;
  lon?: string | null;
  lookupStatus: string;
}

const LOOKUP_CACHE = new Map<string, IpIntelligenceRecord>();
const LOOKUP_CACHE_MAX_SIZE = 5_000;
function cachePut(ip: string, record: IpIntelligenceRecord): void {
  if (LOOKUP_CACHE.size >= LOOKUP_CACHE_MAX_SIZE) {
    // Evict oldest entry (Map preserves insertion order)
    const oldest = LOOKUP_CACHE.keys().next().value;
    if (oldest !== undefined) LOOKUP_CACHE.delete(oldest);
  }
  LOOKUP_CACHE.set(ip, record);
}

function isPublicIp(ip: string): boolean {
  // Basic IPv4 regex
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  // Basic IPv6 regex
  const ipv6Regex = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$|^(([0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4})?::(([0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4})?$/;

  if (ipv4Regex.test(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.some(p => p > 255)) return false;

    // 0.0.0.0/8
    if (parts[0] === 0) return false;
    // 10.0.0.0/8
    if (parts[0] === 10) return false;
    // 127.0.0.0/8
    if (parts[0] === 127) return false;
    // 169.254.0.0/16
    if (parts[0] === 169 && parts[1] === 254) return false;
    // 172.16.0.0/12
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
    // 192.168.0.0/16
    if (parts[0] === 192 && parts[1] === 168) return false;
    // 224.0.0.0/4 (Multicast/Reserved)
    if (parts[0] >= 224) return false;

    return true;
  }

  if (ipv6Regex.test(ip)) {
    const normalized = ip.toLowerCase();
    // ::1
    if (normalized === "::1" || normalized === "0:0:0:0:0:0:0:1") return false;
    // ::/128
    if (normalized === "::" || normalized === "0:0:0:0:0:0:0:0") return false;
    // fc00::/7 (Unique Local Address)
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return false;
    // fe80::/10 (Link Local)
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) return false;

    return true;
  }

  return false;
}

export async function lookupIpIntelligence(ip: string): Promise<IpIntelligenceRecord | null> {
  if (!ip || ip === "unknown") return null;

  const sanitizedIp = ip.replace(/[^a-fA-F0-9.:]/g, "");
  if (!sanitizedIp || !isPublicIp(sanitizedIp)) return null;

  if (LOOKUP_CACHE.has(ip)) return LOOKUP_CACHE.get(ip)!;

  const [existing] = await db.select().from(ipIntelligence).where(eq(ipIntelligence.ip, ip));
  if (existing && existing.lookupStatus === "success") {
    cachePut(ip, existing);
    return existing;
  }

  try {
    const ipApiKey = process.env.IP_API_KEY;
    if (!ipApiKey) {
      return null;
    }
    const baseUrl = `https://pro.ip-api.com/json/${sanitizedIp}?key=${ipApiKey}&fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,proxy,hosting,query`;
    const response = await fetch(baseUrl, {
      signal: AbortSignal.timeout(5000),
    });
    const data: IpApiResponse = await response.json();

    if (data.status === "fail") {
      const record = await upsertIpRecord(ip, {
        lookupStatus: "failed",
      });
      return record;
    }

    const record = await upsertIpRecord(ip, {
      city: data.city || null,
      region: data.regionName || null,
      country: data.country || null,
      countryCode: data.countryCode || null,
      isp: data.isp || null,
      org: data.org || null,
      asNumber: data.as || null,
      timezone: data.timezone || null,
      isVpn: !!data.proxy,
      isProxy: !!data.proxy,
      isHosting: !!data.hosting,
      lat: data.lat?.toString() || null,
      lon: data.lon?.toString() || null,
      lookupStatus: "success",
    });

    cachePut(ip, record);
    return record;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error(`[IP-INTEL] Lookup failed for ${ip}:`, message);
    const record = await upsertIpRecord(ip, {
      lookupStatus: "error",
    });
    return record;
  }
}

async function upsertIpRecord(ip: string, data: IpRecordInsertFields): Promise<IpIntelligenceRecord> {
  const [existing] = await db.select().from(ipIntelligence).where(eq(ipIntelligence.ip, ip));
  if (existing) {
    const [updated] = await db.update(ipIntelligence)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(ipIntelligence.ip, ip))
      .returning();
    return updated;
  }
  const [created] = await db.insert(ipIntelligence)
    .values({
      ip,
      city: data.city ?? null,
      region: data.region ?? null,
      country: data.country ?? null,
      countryCode: data.countryCode ?? null,
      isp: data.isp ?? null,
      org: data.org ?? null,
      asNumber: data.asNumber ?? null,
      timezone: data.timezone ?? null,
      isVpn: data.isVpn ?? false,
      isProxy: data.isProxy ?? false,
      isHosting: data.isHosting ?? false,
      lat: data.lat ?? null,
      lon: data.lon ?? null,
      lookupStatus: data.lookupStatus,
    })
    .returning();
  return created;
}

export async function getIpIntelligence(ip: string): Promise<IpIntelligenceRecord | null> {
  if (!ip || ip === "unknown") return null;
  const [existing] = await db.select().from(ipIntelligence).where(eq(ipIntelligence.ip, ip));
  return existing || null;
}
