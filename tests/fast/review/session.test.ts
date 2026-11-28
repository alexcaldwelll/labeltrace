// T052: who may use the review and owner pages (src/lib/auth/session.ts;
// contracts/api.md; FR-029, FR-033). The Supabase connection is a stand-in (a fake
// user and a fake reviewers row); the real access rules are tested in
// tests/fast/db/review-rls.test.ts.
import { describe, expect, it, vi } from "vitest";

// This runs as plain test code, not Next.js server code, so let the server-only file load.
vi.mock("server-only", () => ({}));

const { requireOwner, requireOwnerForMfaSetup, requireReviewer } =
  await import("@/lib/auth/session");
type SessionClient = import("@/lib/auth/session").SessionClient;

/** A stand-in session: who is signed in, their reviewers row, sign-in level, and MFA. */
function fakeSession(
  userId: string | null,
  row: { role: "reviewer" | "owner"; active: boolean } | null,
  level: "aal1" | "aal2" = "aal2",
  verifiedFactor = true,
): SessionClient {
  return {
    userId: async () => userId,
    reviewerRow: async () => row,
    assuranceLevel: async () => level,
    hasVerifiedFactor: async () => verifiedFactor,
  };
}

describe("requireReviewer and requireOwner (T052)", () => {
  it("signed out → 401", async () => {
    expect(await requireReviewer(fakeSession(null, null))).toEqual({ ok: false, status: 401 });
  });

  it("an inactive reviewer → 403", async () => {
    expect(await requireReviewer(fakeSession("u1", { role: "reviewer", active: false }))).toEqual({
      ok: false,
      status: 403,
    });
  });

  it("the owner passes requireReviewer (FR-033)", async () => {
    expect(await requireReviewer(fakeSession("o1", { role: "owner", active: true }))).toEqual({
      ok: true,
      userId: "o1",
      role: "owner",
    });
  });
});

// Owner-approved extras (2026-11-28, detail 8).
describe("requireReviewer and requireOwner (extras)", () => {
  it("a signed-in user with no reviewers row → 403", async () => {
    expect(await requireReviewer(fakeSession("u2", null))).toEqual({ ok: false, status: 403 });
  });

  it("an active reviewer passes requireReviewer but gets 403 from requireOwner", async () => {
    const session = fakeSession("r1", { role: "reviewer", active: true });
    expect(await requireReviewer(session)).toEqual({ ok: true, userId: "r1", role: "reviewer" });
    expect(await requireOwner(session)).toEqual({ ok: false, status: 403 });
  });

  it("an inactive owner → 403 from both", async () => {
    const session = fakeSession("o2", { role: "owner", active: false });
    expect(await requireReviewer(session)).toEqual({ ok: false, status: 403 });
    expect(await requireOwner(session)).toEqual({ ok: false, status: 403 });
  });
});

describe("owner MFA (T093)", () => {
  it("a password-only owner session gets 403 from requireOwner", async () => {
    const session = fakeSession("o1", { role: "owner", active: true }, "aal1");
    expect(await requireOwner(session)).toEqual({ ok: false, status: 403 });
  });

  it("an aal2 owner session passes requireOwner", async () => {
    const session = fakeSession("o1", { role: "owner", active: true }, "aal2");
    expect(await requireOwner(session)).toEqual({ ok: true, userId: "o1", role: "owner" });
  });
});

// Owner-approved extras (2026-11-28, T093 detail 1).
describe("owner MFA (extras)", () => {
  it("the owner at aal1 still passes requireReviewer", async () => {
    const session = fakeSession("o1", { role: "owner", active: true }, "aal1");
    expect(await requireReviewer(session)).toEqual({ ok: true, userId: "o1", role: "owner" });
  });

  it("the setup page: a password-only owner with no authenticator may open it", async () => {
    const session = fakeSession("o1", { role: "owner", active: true }, "aal1", false);
    expect(await requireOwnerForMfaSetup(session)).toEqual({
      ok: true,
      userId: "o1",
      role: "owner",
    });
  });

  it("the setup page: once an authenticator exists, it needs aal2", async () => {
    const owner = { role: "owner", active: true } as const;
    expect(await requireOwnerForMfaSetup(fakeSession("o1", owner, "aal1", true))).toEqual({
      ok: false,
      status: 403,
    });
    expect(await requireOwnerForMfaSetup(fakeSession("o1", owner, "aal2", true))).toEqual({
      ok: true,
      userId: "o1",
      role: "owner",
    });
  });

  it("the setup page refuses a non-owner", async () => {
    const session = fakeSession("r1", { role: "reviewer", active: true }, "aal1", false);
    expect(await requireOwnerForMfaSetup(session)).toEqual({ ok: false, status: 403 });
  });
});
