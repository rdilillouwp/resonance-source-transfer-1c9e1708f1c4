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

export async function lookupIpIntelligence(ip: string): Promise<IpIntelligenceRecord | null> {
  if (!ip || ip === "unknown" || ip === "127.0.0.1" || ip === "::1") return null;

  if (LOOKUP_CACHE.has(ip)) return LOOKUP_CACHE.get(ip)!;

  const [existing] = await db.select().from(ipIntelligence).where(eq(ipIntelligence.ip, ip));
  if (existing && existing.lookupStatus === "success") {
    LOOKUP_CACHE.set(ip, existing);
    return existing;
  }

  try {
    const sanitizedIp = ip.replace(/[^a-fA-F0-9.:]/g, "");
    if (!sanitizedIp) return null;
    const ipApiKey = process.env.IP_API_KEY;
    const baseUrl = ipApiKey
      ? `https://pro.ip-api.com/json/${sanitizedIp}?key=${ipApiKey}&fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,proxy,hosting,query`
      : `http://ip-api.com/json/${sanitizedIp}?fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,proxy,hosting,query`;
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

    LOOKUP_CACHE.set(ip, record);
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
