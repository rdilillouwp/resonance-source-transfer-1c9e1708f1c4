import { storage } from "../storage";
import { db } from "../db";
import { rewardsClaimed, inviteCodes } from "@shared/schema";
import type { RewardType } from "@shared/schema";
import { eq, sql } from "drizzle-orm";

export interface RewardGrantResult {
  granted: boolean;
  alreadyClaimed?: boolean;
  inviteCodeId?: number;
  newMaxUses?: number;
}

export async function grantReward(
  inviteCodeId: number,
  rewardType: RewardType,
  metadata?: Record<string, unknown>
): Promise<RewardGrantResult> {
  const inviteCode = await storage.getInviteCodeById(inviteCodeId);
  if (!inviteCode) {
    throw new Error(`[REWARDS] grantReward: invite code id=${inviteCodeId} not found`);
  }

  return await db.transaction(async (tx) => {
    const insertResult = await tx
      .insert(rewardsClaimed)
      .values({
        inviteCodeId,
        rewardType,
        metadata: metadata ?? null,
      })
      .onConflictDoNothing()
      .returning();

    if (insertResult.length === 0) {
      return { granted: false, alreadyClaimed: true };
    }

    const [updated] = await tx
      .update(inviteCodes)
      .set({ maxUses: sql`${inviteCodes.maxUses} + 1` })
      .where(eq(inviteCodes.id, inviteCodeId))
      .returning({ maxUses: inviteCodes.maxUses });

    if (!updated) {
      throw new Error(`[REWARDS] grantReward: atomic increment failed — invite code id=${inviteCodeId} not found during update`);
    }

    const newMaxUses = updated.maxUses;
    const delta = 1;

    await storage.createAuditLog({
      sessionId: null,
      action: "reward_granted",
      details: {
        inviteCodeId,
        code: inviteCode.code,
        rewardType,
        delta,
        newMaxUses,
        operation: "grantReward",
        atomic: true,
        metadata,
        timestamp: new Date().toISOString(),
      },
    });

    console.log(`[REWARDS] Granted "${rewardType}" reward for invite code ${inviteCode.code} (newMaxUses=${newMaxUses})`);

    return { granted: true, inviteCodeId, newMaxUses };
  });
}

export async function getOrCreateReferralSlug(inviteCodeId: number): Promise<string | null> {
  const inviteCode = await storage.getInviteCodeById(inviteCodeId);
  if (!inviteCode) return null;

  if (inviteCode.referralSlug) return inviteCode.referralSlug;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const slug = generateReferralSlug();
      const updated = await storage.setInviteCodeReferralSlug(inviteCodeId, slug);
      if (updated?.referralSlug) return updated.referralSlug;
    } catch (err: any) {
      if (attempt === 2) {
        console.error("[REWARDS] Failed to generate referral slug after 3 attempts:", err);
        return null;
      }
    }
  }
  return null;
}

function generateReferralSlug(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let slug = "";
  for (let i = 0; i < 8; i++) {
    slug += chars[Math.floor(Math.random() * chars.length)];
  }
  return slug;
}

export async function checkAndGrantReferralRewards(referredInviteCodeId: number): Promise<void> {
  const referral = await storage.getReferralByReferredInviteCode(referredInviteCodeId);
  if (!referral || referral.rewardGranted) return;

  if (!referral.referredCompletedRun) {
    await storage.updateReferral(referral.id, { referredCompletedRun: true });
  }

  let allGrantsSucceeded = true;

  try {
    const referrerResult = await grantReward(referral.referrerInviteCodeId, "referral", {
      referredInviteCodeId,
      referralId: referral.id,
      type: "referrer",
    });
    if (!referrerResult.granted && !referrerResult.alreadyClaimed) {
      allGrantsSucceeded = false;
    }
  } catch (err) {
    console.error(`[REWARDS] grantReward threw for referrer invite code ${referral.referrerInviteCodeId}:`, err);
    allGrantsSucceeded = false;
  }

  if (referredInviteCodeId) {
    try {
      const referredResult = await grantReward(referredInviteCodeId, "referral", {
        referrerInviteCodeId: referral.referrerInviteCodeId,
        referralId: referral.id,
        type: "referred",
      });
      if (!referredResult.granted && !referredResult.alreadyClaimed) {
        allGrantsSucceeded = false;
      }
    } catch (err) {
      console.error(`[REWARDS] grantReward threw for referred invite code ${referredInviteCodeId}:`, err);
      allGrantsSucceeded = false;
    }
  }

  if (allGrantsSucceeded) {
    await storage.updateReferral(referral.id, {
      referredCompletedRun: true,
      rewardGranted: true,
    });
  } else {
    console.error(`[REWARDS] Some referral grants failed for referral ${referral.id}, leaving retryable`);
  }
}
