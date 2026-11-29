// @vitest-environment jsdom
//
// T061: the owner pages (src/app/owner/flags/page.tsx, grader-summary/page.tsx, and
// flags/decision-form.tsx). The access check and the database store are stand-ins.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const access = vi.hoisted(() => ({ result: { ok: true, userId: "o1", role: "owner" } as unknown }));
const store = vi.hoisted(() => ({
  flags: [] as unknown[],
  decisions: [] as { decided_at: string; agrees_with_grader: boolean }[],
  gaveUp: [] as unknown[],
}));
vi.mock("@/lib/auth/session", () => ({ requireOwner: async () => access.result }));
vi.mock("@/lib/owner/flags", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/owner/flags")>();
  return {
    ...real,
    sessionOwnerStore: async () => ({
      listFlags: async () => store.flags,
      decisions: async () => store.decisions,
      gaveUp: async () => store.gaveUp,
      addDecision: async () => "saved",
    }),
  };
});

const { default: OwnerFlagsPage } = await import("@/app/owner/flags/page");
const { default: GraderSummaryPage } = await import("@/app/owner/grader-summary/page");
const { default: DecisionForm } = await import("@/app/owner/flags/decision-form");

afterEach(() => {
  cleanup();
  access.result = { ok: true, userId: "o1", role: "owner" };
  store.flags = [];
  store.decisions = [];
  store.gaveUp = [];
  vi.unstubAllGlobals();
});

describe("owner pages (T061)", () => {
  it("a non-owner is blocked", async () => {
    access.result = { ok: false, status: 403 };
    render(await OwnerFlagsPage());
    expect(screen.getByText("Only the owner can see this page.")).toBeDefined();
    cleanup();
    render(await GraderSummaryPage());
    expect(screen.getByText("Only the owner can see this page.")).toBeDefined();
  });

  it("the rate is displayed", async () => {
    store.decisions = [
      ...Array.from({ length: 34 }, () => ({
        decided_at: "2026-11-15T18:00:00Z",
        agrees_with_grader: true,
      })),
      ...Array.from({ length: 6 }, () => ({
        decided_at: "2026-11-15T18:00:00Z",
        agrees_with_grader: false,
      })),
    ];
    render(await GraderSummaryPage());
    expect(screen.getByText("15.0%")).toBeDefined();
  });
});

// Owner-approved extras (2026-11-29, T061 detail 4).
describe("owner pages (extras)", () => {
  it("signed out gives the sign-in link", async () => {
    access.result = { ok: false, status: 401 };
    render(await OwnerFlagsPage());
    expect(screen.getByRole("link", { name: "sign in" }).getAttribute("href")).toBe(
      "/login?next=/owner/flags",
    );
  });

  it("the flags page lists a stand-in flag with its question and answer", async () => {
    store.flags = [
      {
        grader_result_id: "11111111-2222-4333-8444-555555555555",
        source: "test",
        grade: "fail",
        grader_reason: "Cites the wrong section.",
        grader_model: "test-grader",
        graded_at: "2026-11-29T10:00:00Z",
        question: "Is Reyvow better than Imitrex?",
        answer: "I can't compare medicines.",
        test_run_id: "run-1",
        test_entry_id: "refusals-001",
        log_entry_id: null,
      },
    ];
    render(await OwnerFlagsPage());
    expect(screen.getByText("Question: Is Reyvow better than Imitrex?")).toBeDefined();
    expect(screen.getByText("Answer: I can't compare medicines.")).toBeDefined();
  });

  it("the decision form shows the route's error message on a 400", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "A reason is required." }, { status: 400 })),
    );
    render(<DecisionForm graderResultId="11111111-2222-4333-8444-555555555555" />);
    fireEvent.click(screen.getByLabelText("I disagree with the grader"));
    fireEvent.submit(screen.getByRole("button", { name: "Save decision" }));
    expect((await screen.findByRole("alert")).textContent).toBe("A reason is required.");
  });

  it("the summary shows None when there are no gave-up entries", async () => {
    render(await GraderSummaryPage());
    expect(screen.getByText("None")).toBeDefined();
  });
});
