// T074: the release check (research R21). Run by .github/workflows/release.yml when a
// `v*` tag is pushed.
//
//   1. The tag must have been pushed by the owner (OWNER in src/lib/ci/gate.ts).
//   2. The tagged commit must be on main.
//   3. The tagged commit needs a passed test_runs row made with the models in
//      src/config/models.ts at that commit (the same run check as ai-gate), and every
//      grader flag from all of its runs must have an owner decision (T062). It reads
//      results with the read-only AI_GATE_DATABASE_URL login.
//   4. T042: every such passing run needs a saved label-pointer rate, and the highest
//      one must be 5% or less (decideRelease).
//
// Publishing to Netlify is T074b (release milestone); for now a passing check
// publishes nothing.
//
// Settings (environment variables): TAG_SHA, PUSHER, AI_GATE_DATABASE_URL.
// Runs with plain Node, so imports are relative and end in `.ts`.
import { execFileSync } from "node:child_process";
import { ANSWER_MODEL, GRADER_MODEL } from "../src/config/models.ts";
import { OWNER, decideRelease, type TestRun } from "../src/lib/ci/gate.ts";

const SHA = /^[0-9a-f]{40}$/;

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

function isOnMain(sha: string): boolean {
  try {
    git("merge-base", "--is-ancestor", sha, "origin/main");
    return true;
  } catch {
    return false;
  }
}

async function readRuns(databaseUrl: string, sha: string): Promise<TestRun[]> {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    // T062: each run's grader flags with no owner decision yet. ai_gate_reader may read
    // only the columns this needs (migration 0008).
    const { rows } = await client.query<TestRun>(
      `select r.status, r.answer_model, r.grader_model, r.pointer_rate,
              (select count(*)::int from public.grader_results g
                where g.test_run_id = r.id and g.needs_owner_decision
                  and not exists (select 1 from public.owner_flag_decisions d
                                   where d.grader_result_id = g.id)) as undecided_flags
         from public.test_runs r
        where r.commit_sha = $1`,
      [sha],
    );
    // If a count is missing, stop: the gate never passes when it can't check.
    if (rows.some((row) => !Number.isInteger(row.undecided_flags))) {
      throw new Error("Couldn't count the undecided grader flags for this commit");
    }
    // Postgres sends numeric values as text; turn the pointer rate into a number.
    return rows.map((row) => ({
      ...row,
      pointer_rate:
        row.pointer_rate === null || row.pointer_rate === undefined
          ? null
          : Number(row.pointer_rate),
    }));
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const tag = process.env.TAG_SHA ?? "";
  const pusher = process.env.PUSHER ?? "";
  if (!SHA.test(tag)) throw new Error("TAG_SHA must be a full commit ID");
  const checkedOut = git("rev-parse", "HEAD").trim();
  if (checkedOut !== tag) {
    throw new Error(`The checked-out commit ${checkedOut} isn't the tagged commit ${tag}`);
  }

  const onMain = isOnMain(tag);
  console.log(`Tagged commit: ${tag}. Pushed by: ${pusher || "unknown"}. On main: ${onMain}.`);

  // Only read the database once the owner and main checks could pass.
  let runs: TestRun[] = [];
  if (pusher === OWNER && onMain) {
    const databaseUrl = process.env.AI_GATE_DATABASE_URL;
    if (!databaseUrl) throw new Error("AI_GATE_DATABASE_URL is not set");
    runs = await readRuns(databaseUrl, tag);
    console.log(`AI test runs recorded for ${tag}: ${runs.length}.`);
  }

  const result = decideRelease({
    pusher,
    onMain,
    runs,
    models: { answer: ANSWER_MODEL.id, grader: GRADER_MODEL.id },
  });
  console.log(result.message);
  process.exitCode = result.pass ? 0 : 1;
}

main().catch((error: unknown) => {
  // pg's error messages never include the password.
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
