import { describe, it, expect, vi, beforeEach } from "vitest";

const getUserSessionByToken = vi.fn();
const getInviteCodeById = vi.fn();

vi.mock("../../server/storage", () => ({
  storage: {
    getUserSessionByToken: (...a: unknown[]) => getUserSessionByToken(...a),
    getInviteCodeById: (...a: unknown[]) => getInviteCodeById(...a),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

import { requirePatentCapability } from "../../server/lib/validation/capability-gate";

function makeReq(token?: string) {
  return { headers: token ? { cookie: `connect.sid=${encodeURIComponent(token)}` } : {} } as any;
}
function makeRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

describe("requirePatentCapability — endpoint-level capability gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when no session token is presented", async () => {
    const req = makeReq();
    const res = makeRes();
    const ok = await requirePatentCapability(req, res);
    expect(ok).toBe(false);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/token required/i) }));
  });

  it("returns 401 when token does not resolve to a user session with an invite", async () => {
    getUserSessionByToken.mockResolvedValueOnce(null);
    const ok1 = await requirePatentCapability(makeReq("t1"), makeRes());
    expect(ok1).toBe(false);
    getUserSessionByToken.mockResolvedValueOnce({ inviteCodeId: null });
    const res = makeRes();
    const ok2 = await requirePatentCapability(makeReq("t2"), res);
    expect(ok2).toBe(false);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("returns 403 when invite code is NOT PATENT_FULL_VALIDATION", async () => {
    getUserSessionByToken.mockResolvedValueOnce({ inviteCodeId: 1 });
    getInviteCodeById.mockResolvedValueOnce({ id: 1, code: "REGULAR_INVITE" });
    const res = makeRes();
    const ok = await requirePatentCapability(makeReq("t3"), res);
    expect(ok).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/capability not granted/i) }));
  });

  it("returns 403 when invite lookup yields nothing (deleted invite)", async () => {
    getUserSessionByToken.mockResolvedValueOnce({ inviteCodeId: 99 });
    getInviteCodeById.mockResolvedValueOnce(null);
    const res = makeRes();
    const ok = await requirePatentCapability(makeReq("t4"), res);
    expect(ok).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("returns true when invite code is PATENT_FULL_VALIDATION", async () => {
    getUserSessionByToken.mockResolvedValueOnce({ inviteCodeId: 7 });
    getInviteCodeById.mockResolvedValueOnce({ id: 7, code: "PATENT_FULL_VALIDATION" });
    const res = makeRes();
    const ok = await requirePatentCapability(makeReq("t5"), res);
    expect(ok).toBe(true);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("rejects a code that is a similar-but-not-exact match (no prefix/suffix tolerance)", async () => {
    for (const variant of [
      "patent_full_validation",
      "PATENT_FULL_VALIDATION ",
      " PATENT_FULL_VALIDATION",
      "PATENT_FULL_VALIDATION_2",
      "X_PATENT_FULL_VALIDATION",
    ]) {
      getUserSessionByToken.mockResolvedValueOnce({ inviteCodeId: 5 });
      getInviteCodeById.mockResolvedValueOnce({ id: 5, code: variant });
      const res = makeRes();
      const ok = await requirePatentCapability(makeReq("t6"), res);
      expect(ok, `variant ${JSON.stringify(variant)} must NOT pass`).toBe(false);
      expect(res.status).toHaveBeenCalledWith(403);
    }
  });
});
