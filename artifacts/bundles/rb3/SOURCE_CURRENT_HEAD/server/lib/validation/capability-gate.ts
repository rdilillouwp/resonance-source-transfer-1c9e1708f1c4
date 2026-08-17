import type { Request, Response } from "express";
import { storage } from "../../storage";

export const PATENT_VALIDATION_INVITE_CODE = "PATENT_FULL_VALIDATION";

function getSessionTokenLocal(req: Request): string | undefined {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return undefined;
  const m = cookieHeader.match(/(?:^|;\s*)connect\.sid=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : undefined;
}

export async function requirePatentCapability(
  req: Request,
  res: Response,
  getSessionToken: (req: Request) => string | undefined = getSessionTokenLocal,
): Promise<boolean> {
  const token = getSessionToken(req);
  if (!token) {
    res.status(401).json({ message: "Session token required." });
    return false;
  }
  const userSession = await storage.getUserSessionByToken(token);
  if (!userSession?.inviteCodeId) {
    res.status(401).json({ message: "Session not associated with an invite code." });
    return false;
  }
  const invite = await storage.getInviteCodeById(userSession.inviteCodeId);
  if (!invite || invite.code !== PATENT_VALIDATION_INVITE_CODE) {
    res.status(403).json({ message: "Patent validation capability not granted to this session." });
    return false;
  }
  return true;
}
