// T060: the owner routes (src/lib/owner/flags.ts; contracts/api.md "Owner endpoints";
// FR-038, FR-039). The access check and the database store are stand-ins; the real
// access rules are tested in tests/fast/db/grader-schema.test.ts.
import { describe, expect, it, vi } from "vitest";

// This runs as plain test code, not Next.js server code, so let the server-only files load.
vi.mock("server-only", () => ({}));

const { decisionResponse, listFlagsResponse, MESSAGES, summaryResponse } =
  await import("@/lib/owner/flags");
const { requireOwner } = await import("@/lib/auth/session");
type OwnerDeps = import("@/lib/owner/flags").OwnerDeps;
type OwnerStore = import("@/lib/owner/flags").OwnerStore;
type AccessResult = import("@/lib/auth/session").AccessResult;

const FLAG_ID = "11111111-2222-4333-8444-555555555555";
const OWNER: AccessResult = { ok: true, userId: "owner-1", role: "owner" };

function fakeStore(overrides: Partial<OwnerStore> = {}): OwnerStore {
  return {
    listFlags: async () => [],
    addDecision: async () => "saved",
    decisions: async () => [],
    gaveUp: async () => [],
    ...overrides,
  };
}

function deps(access: AccessResult, store: OwnerStore = fakeStore()): OwnerDeps {
  return { access: async () => access, store: async () => store };
}

function post(body: unknown): Request {
  return new Request(`http://localhost/api/owner/flags/${FLAG_ID}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const list = (url = "http://localhost/api/owner/flags") => new Request(url);

/** n decisions in a month, the first `disagree` of them disagreeing with the grader. */
function decisionsIn(time: string, n: number, disagree: number) {
  return Array.from({ length: n }, (_, i) => ({
    decided_at: time,
    agrees_with_grader: i >= disagree,
  }));
}

describe("owner routes (T060)", () => {
  it("a reviewer → 403 on every owner route", async () => {
    const reviewer = deps({ ok: false, status: 403 });
    expect((await listFlagsResponse(list(), reviewer)).status).toBe(403);
    expect(
      (await decisionResponse(post({ agrees_with_grader: true, reason: "x" }), FLAG_ID, reviewer))
        .status,
    ).toBe(403);
    expect((await summaryResponse(reviewer)).status).toBe(403);
  });

  it("no reason → 400", async () => {
    const reply = await decisionResponse(post({ agrees_with_grader: false }), FLAG_ID, deps(OWNER));
    expect(reply.status).toBe(400);
  });

  it("a second decision → 409", async () => {
    const reply = await decisionResponse(
      post({ agrees_with_grader: false, reason: "Misread." }),
      FLAG_ID,
      deps(OWNER, fakeStore({ addDecision: async () => "duplicate" })),
    );
    expect(reply.status).toBe(409);
    // Owner-approved (2026-11-28): the exact error text.
    expect(await reply.json()).toEqual({ error: MESSAGES.duplicate });
  });

  it("6 disagreements out of 40 → rate 0.15 with the right month counts", async () => {
    const decisions = [
      ...decisionsIn("2026-11-15T18:00:00Z", 30, 4),
      ...decisionsIn("2026-12-10T18:00:00Z", 10, 2),
    ];
    const reply = await summaryResponse(
      deps(OWNER, fakeStore({ decisions: async () => decisions })),
    );
    expect(await reply.json()).toEqual({
      total_decisions: 40,
      disagreements: 6,
      disagreement_rate: 0.15,
      by_month: [
        { month: "2026-11", decisions: 30, disagreements: 4 },
        { month: "2026-12", decisions: 10, disagreements: 2 },
      ],
    });
  });

  it("0 decisions → rate 0 with no error", async () => {
    const reply = await summaryResponse(deps(OWNER));
    expect(reply.status).toBe(200);
    expect(await reply.json()).toEqual({
      total_decisions: 0,
      disagreements: 0,
      disagreement_rate: 0,
      by_month: [],
    });
  });
});

// Owner-approved extras (2026-11-28, T060 detail 7).
describe("owner routes (extras)", () => {
  it("signed out → 401", async () => {
    const reply = await listFlagsResponse(list(), deps({ ok: false, status: 401 }));
    expect(reply.status).toBe(401);
    // Owner-approved (2026-11-28): the exact error text.
    expect(await reply.json()).toEqual({ error: MESSAGES.signIn });
  });

  it("an owner signed in with only a password (aal1) → 403", async () => {
    const aal1Owner = {
      userId: async () => "owner-1",
      reviewerRow: async () => ({ role: "owner" as const, active: true }),
      assuranceLevel: async () => "aal1" as const,
      hasVerifiedFactor: async () => true,
    };
    const reply = await summaryResponse({
      access: () => requireOwner(aal1Owner),
      store: async () => fakeStore(),
    });
    expect(reply.status).toBe(403);
  });

  it("a blank reason → 400", async () => {
    const reply = await decisionResponse(
      post({ agrees_with_grader: true, reason: "   " }),
      FLAG_ID,
      deps(OWNER),
    );
    expect(reply.status).toBe(400);
    // Owner-approved (2026-11-28): the exact error text.
    expect(await reply.json()).toEqual({ error: MESSAGES.reasonRequired });
  });

  it("a wrong type for agrees_with_grader → 400", async () => {
    const reply = await decisionResponse(
      post({ agrees_with_grader: "no", reason: "Misread." }),
      FLAG_ID,
      deps(OWNER),
    );
    expect(reply.status).toBe(400);
  });

  it("a passing grade or unknown id → 404", async () => {
    const notFound = deps(OWNER, fakeStore({ addDecision: async () => "not_found" }));
    const body = { agrees_with_grader: true, reason: "x" };
    expect((await decisionResponse(post(body), FLAG_ID, notFound)).status).toBe(404);
    expect((await decisionResponse(post(body), "not-a-uuid", deps(OWNER))).status).toBe(404);
  });

  it("the source filter is passed to the store", async () => {
    const listFlags = vi.fn(async () => []);
    await listFlagsResponse(
      list("http://localhost/api/owner/flags?source=test"),
      deps(OWNER, fakeStore({ listFlags })),
    );
    expect(listFlags).toHaveBeenCalledWith("test", 200);
  });

  it("a decision at 2026-12-01 03:00 UTC (9 PM Central on November 30) counts in November", async () => {
    const decisions = [{ decided_at: "2026-12-01T03:00:00Z", agrees_with_grader: true }];
    const reply = await summaryResponse(
      deps(OWNER, fakeStore({ decisions: async () => decisions })),
    );
    expect((await reply.json()).by_month).toEqual([
      { month: "2026-11", decisions: 1, disagreements: 0 },
    ]);
  });
});
