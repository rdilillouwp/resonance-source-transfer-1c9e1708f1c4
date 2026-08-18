export interface ProtocolTier {
  slug: string;
  publicLabel: string;
  creditCost: number;
  description: string;
}

export const PROTOCOL_TIERS: ProtocolTier[] = [
  {
    slug: "focused",
    publicLabel: "Focused Analysis",
    creditCost: 2,
    description: "Rapid structured analysis for time-sensitive decisions.",
  },
  {
    slug: "full_protocol",
    publicLabel: "Full Protocol",
    creditCost: 6,
    description: "Comprehensive multi-phase reasoning with full evidence chain and certification.",
  },
];

export const ALLOWED_TIER_SLUGS = ["focused", "full_protocol"] as const;
export type AllowedTierSlug = typeof ALLOWED_TIER_SLUGS[number];
export const DEFAULT_V1_TIER_SLUG: AllowedTierSlug = "focused";

export function getTierBySlug(slug: string): ProtocolTier | undefined {
  return PROTOCOL_TIERS.find(t => t.slug === slug);
}

export function isPositiveSafeCreditCost(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
