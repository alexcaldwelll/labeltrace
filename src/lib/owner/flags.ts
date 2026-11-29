// T060: the owner's grader-flag routes (contracts/api.md "Owner endpoints"; FR-038,
// FR-039). The route files in src/app/api/owner/ only pass each request here.
//
// - GET  /api/owner/flags                         flags that still need a decision
// - POST /api/owner/flags/{grader_result_id}/decision   the owner's decision
// - GET  /api/owner/grader-summary                total, disagreements, rate, by month
//
// Access: requireOwner() first (the active owner, signed in with password and code,
// aal2). Then every query runs as the owner's own signed-in session with the public
// key (owner's decision 1A, 2026-11-28), so the database's owner rules (migrations
// 0007, 0010) apply a second time. The admin key is never used here.
//
// Months in the summary are U.S. Central time, the project's time zone for dates
// (decision 2A). Unexpected errors are logged by type only, never with any question
// or answer text.
import "server-only";

import { z } from "zod";

import { createSessionSupabase, requireOwner, type AccessResult } from "@/lib/auth/session";
import { serverLog } from "@/lib/log/server-log";

/** At most this many flags are listed (the newest first). */
export const FLAG_LIST_LIMIT = 200;

/** One flag that needs the owner's decision. */
export type FlagItem = {
  grader_result_id: string;
  source: "real" | "test";
  grade: "fail";
  grader_reason: string | null;
  grader_model: string;
  graded_at: string;
  /** The scrubbed question: from the grade itself (test) or its log row (real). */
  question: string | null;
  /** The answer that was graded: from the grade itself (test) or its log row (real). */
  answer: string | null;
  test_run_id: string | null;
  test_entry_id: string | null;
  log_entry_id: string | null;
};

export type DecisionOutcome = "saved" | "duplicate" | "not_found" | "forbidden";

/** A real answer the grader couldn't grade after 5 tries (T061, data-model.md). */
export type GaveUpEntry = {
  id: string;
  created_at: string;
  answer_type: string;
  scrubbed_question: string | null;
};

/** At most this many gave-up entries are listed (the newest first). */
export const GAVE_UP_LIMIT = 200;

/** What the routes read and write. The real one queries as the owner; tests pass a fake. */
export interface OwnerStore {
  listFlags(source: "real" | "test" | undefined, limit: number): Promise<FlagItem[]>;
  addDecision(decision: {
    graderResultId: string;
    ownerId: string;
    agreesWithGrader: boolean;
    reason: string;
  }): Promise<DecisionOutcome>;
  decisions(): Promise<{ decided_at: string; agrees_with_grader: boolean }[]>;
  /** T061: log entries with grading_status = grading_gave_up, the newest first. */
  gaveUp(limit: number): Promise<GaveUpEntry[]>;
}

export interface OwnerDeps {
  access: () => Promise<AccessResult>;
  store: () => Promise<OwnerStore>;
}

export const MESSAGES = {
  signIn: "Please sign in.",
  ownerOnly: "Only the owner can do this.",
  badBody: "Send agrees_with_grader (true or false) and a reason.",
  reasonRequired: "A reason is required.",
  noSuchFlag: "No such flag.",
  duplicate: "This flag already has a decision.",
  failed: "Something went wrong. Please try again.",
} as const;

function errorReply(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function accessReply(access: Extract<AccessResult, { ok: false }>): Response {
  return access.status === 401
    ? errorReply(401, MESSAGES.signIn)
    : errorReply(403, MESSAGES.ownerOnly);
}

/** Logs an unexpected error by its type only. */
function logFailure(event: string, error: unknown): void {
  const typeOnly = new Error("");
  typeOnly.name = error instanceof Error ? error.name : typeof error;
  serverLog.error(event, typeOnly);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const decisionBody = z.object({ agrees_with_grader: z.boolean(), reason: z.string() });

/** GET /api/owner/flags?source=real|test */
export async function listFlagsResponse(request: Request, deps: OwnerDeps): Promise<Response> {
  const access = await deps.access();
  if (!access.ok) return accessReply(access);
  try {
    const param = new URL(request.url).searchParams.get("source");
    const source = param === "real" || param === "test" ? param : undefined;
    const flags = await (await deps.store()).listFlags(source, FLAG_LIST_LIMIT);
    return Response.json({ flags });
  } catch (error) {
    logFailure("owner_flags_failed", error);
    return errorReply(500, MESSAGES.failed);
  }
}

/** POST /api/owner/flags/{grader_result_id}/decision */
export async function decisionResponse(
  request: Request,
  graderResultId: string,
  deps: OwnerDeps,
): Promise<Response> {
  const access = await deps.access();
  if (!access.ok) return accessReply(access);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorReply(400, MESSAGES.badBody);
  }
  const parsed = decisionBody.safeParse(body);
  if (!parsed.success) return errorReply(400, MESSAGES.badBody);
  const reason = parsed.data.reason.trim();
  if (reason === "") return errorReply(400, MESSAGES.reasonRequired);
  if (!UUID.test(graderResultId)) return errorReply(404, MESSAGES.noSuchFlag);
  try {
    const outcome = await (
      await deps.store()
    ).addDecision({
      graderResultId,
      ownerId: access.userId,
      agreesWithGrader: parsed.data.agrees_with_grader,
      reason,
    });
    if (outcome === "duplicate") return errorReply(409, MESSAGES.duplicate);
    if (outcome === "not_found") return errorReply(404, MESSAGES.noSuchFlag);
    if (outcome === "forbidden") return errorReply(403, MESSAGES.ownerOnly);
    return Response.json({ saved: true }, { status: 201 });
  } catch (error) {
    logFailure("owner_decision_failed", error);
    return errorReply(500, MESSAGES.failed);
  }
}

/** The month of a time in U.S. Central time, like "2026-11" (decision 2A). */
export function centralMonth(time: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date(time));
  const year = parts.find((part) => part.type === "year")!.value;
  const month = parts.find((part) => part.type === "month")!.value;
  return `${year}-${month}`;
}

export type GraderSummary = {
  total_decisions: number;
  disagreements: number;
  disagreement_rate: number;
  by_month: { month: string; decisions: number; disagreements: number }[];
};

/** The disagreement rate (FR-039): plain ratio, 0 with no decisions. */
export function summarize(
  decisions: readonly { decided_at: string; agrees_with_grader: boolean }[],
): GraderSummary {
  const months = new Map<string, { decisions: number; disagreements: number }>();
  let disagreements = 0;
  for (const decision of decisions) {
    const month = centralMonth(decision.decided_at);
    const counts = months.get(month) ?? { decisions: 0, disagreements: 0 };
    counts.decisions += 1;
    if (!decision.agrees_with_grader) {
      counts.disagreements += 1;
      disagreements += 1;
    }
    months.set(month, counts);
  }
  return {
    total_decisions: decisions.length,
    disagreements,
    disagreement_rate: decisions.length === 0 ? 0 : disagreements / decisions.length,
    by_month: [...months]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, counts]) => ({ month, ...counts })),
  };
}

/** GET /api/owner/grader-summary */
export async function summaryResponse(deps: OwnerDeps): Promise<Response> {
  const access = await deps.access();
  if (!access.ok) return accessReply(access);
  try {
    return Response.json(summarize(await (await deps.store()).decisions()));
  } catch (error) {
    logFailure("owner_summary_failed", error);
    return errorReply(500, MESSAGES.failed);
  }
}

type GraderRow = {
  id: string;
  source: "real" | "test";
  grade: "fail";
  grader_reason: string | null;
  grader_model: string;
  graded_at: string;
  scrubbed_question: string | null;
  answer: string | null;
  test_run_id: string | null;
  test_entry_id: string | null;
  log_entry_id: string | null;
  log_entries: { scrubbed_question: string | null; answer: string | null } | null;
};

/** The real store: queries as the signed-in owner (decision 1A). */
export async function sessionOwnerStore(): Promise<OwnerStore> {
  const supabase = await createSessionSupabase();
  return {
    async listFlags(source, limit) {
      let query = supabase
        .from("grader_results")
        .select(
          "id, source, grade, grader_reason, grader_model, graded_at, scrubbed_question, answer, " +
            "test_run_id, test_entry_id, log_entry_id, " +
            "log_entries(scrubbed_question, answer), owner_flag_decisions!left(id)",
        )
        .eq("needs_owner_decision", true)
        .is("owner_flag_decisions", null)
        .order("graded_at", { ascending: false })
        .limit(limit);
      if (source) query = query.eq("source", source);
      const { data, error } = await query;
      if (error) throw new Error(`Couldn't list the flags (${error.code}).`);
      return (data as unknown as GraderRow[]).map((row) => ({
        grader_result_id: row.id,
        source: row.source,
        grade: row.grade,
        grader_reason: row.grader_reason,
        grader_model: row.grader_model,
        graded_at: row.graded_at,
        question:
          row.source === "test"
            ? row.scrubbed_question
            : (row.log_entries?.scrubbed_question ?? null),
        answer: row.source === "test" ? row.answer : (row.log_entries?.answer ?? null),
        test_run_id: row.test_run_id,
        test_entry_id: row.test_entry_id,
        log_entry_id: row.log_entry_id,
      }));
    },
    async addDecision(decision) {
      const { error } = await supabase.from("owner_flag_decisions").insert({
        grader_result_id: decision.graderResultId,
        owner_id: decision.ownerId,
        agrees_with_grader: decision.agreesWithGrader,
        reason: decision.reason,
      });
      if (!error) return "saved";
      // 23505: already decided. 23514 (the owner check) and 23503 (no such grade):
      // not a flag this owner can decide. 42501: the access rule refused it.
      if (error.code === "23505") return "duplicate";
      if (error.code === "23514" || error.code === "23503") return "not_found";
      if (error.code === "42501") return "forbidden";
      throw new Error(`Couldn't save the decision (${error.code}).`);
    },
    async decisions() {
      const { data, error } = await supabase
        .from("owner_flag_decisions")
        .select("decided_at, agrees_with_grader");
      if (error) throw new Error(`Couldn't read the decisions (${error.code}).`);
      return data as { decided_at: string; agrees_with_grader: boolean }[];
    },
    async gaveUp(limit) {
      // The owner can read log_entries because the owner counts as a reviewer (0006).
      const { data, error } = await supabase
        .from("log_entries")
        .select("id, created_at, answer_type, scrubbed_question")
        .eq("grading_status", "grading_gave_up")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw new Error(`Couldn't read the gave-up entries (${error.code}).`);
      return data as GaveUpEntry[];
    },
  };
}

/** The real access check and store. */
export function realOwnerDeps(): OwnerDeps {
  return { access: () => requireOwner(), store: sessionOwnerStore };
}
