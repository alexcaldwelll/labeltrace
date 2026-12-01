// T015: the ai-gate decision, part 1 (FR-045, research R16). T062: part 2 (FR-039).
//
// Pure code (inputs in, decision out) so it can be tested without GitHub or a
// database. scripts/ai-gate.ts gathers the inputs and calls it.
//
// 1. The AI-related list (.github/ai-related-paths.txt). One pattern per line.
//    Lines starting with "#" and blank lines are skipped. A line ending in "/**"
//    means everything inside that folder. A line with no "*" matches that exact
//    file. Any other use of "*" is refused, so a pattern can never quietly match
//    nothing.
// 2. A changed file is AI-related if EITHER copy of the list names it: the PR's
//    base (main) or the PR's latest commit. So a PR can't remove its own files
//    from the list (owner's decision D1, 2026-11-25).
// 3. If any changed file is AI-related, the PR's latest commit needs a test_runs
//    row with status "passed" whose answer_model and grader_model both match
//    src/config/models.ts at that commit.
//
//    T062 (part 2, FR-039): every grader flag from the commit's runs must have an
//    owner decision. The undecided flags are added up across ALL runs for the commit
//    (passed, failed, and incomplete), not just the newest passing one, so re-running
//    until the grader stops flagging, or past a failed run, can't skip the owner's
//    review (owner's decisions, 2026-11-29). Fail message:
//    "N grader flags need your decision".
//
// 4. The release check (T074) uses the same run check for the tagged commit, after
//    making sure the owner pushed the tag and the tagged commit is on main.
//    T042 (SC-004; owner's decisions, 2026-11-30): the release also needs the label-
//    pointer rate saved on every passing run with the configured models ("The label-
//    pointer rate is missing." otherwise). With more than one such run, the highest
//    rate counts; above 5% fails ("The label-pointer rate is above 5%"). A PR run is
//    never failed by its pointer rate: the run report only warns.
//
// Plain TypeScript with no imports, so scripts/ai-gate.ts and
// scripts/release-check.ts can load it with plain Node.

export const MESSAGES = {
  noRun: "Run the ai-tests workflow on this commit",
  incomplete: "The AI test run is incomplete. Run the ai-tests workflow again",
  failed: "The AI test run failed. Fix the failures and run the ai-tests workflow again",
  modelMismatch:
    "The AI test run used a different model than src/config/models.ts. Run the ai-tests workflow with the configured models",
  noRunRelease: "Run the ai-tests workflow on this commit before releasing",
  notOwner: "Only the owner can release",
  notOnMain: "Releases must be tagged on a commit in main",
  pointerRateMissing: "The label-pointer rate is missing.",
  pointerRateHigh: "The label-pointer rate is above 5%",
} as const;

/** T042: a release fails above this label-pointer rate (SC-004). */
export const RELEASE_POINTER_RATE_LIMIT = 0.05;

/** The only account allowed to release (research R17, R21). */
export const OWNER = "alexcaldwelll";

export type Pattern = { kind: "folder"; prefix: string } | { kind: "file"; path: string };

/** Reads the AI-related list. Throws on a pattern shape it doesn't support. */
export function parsePatterns(text: string): Pattern[] {
  const patterns: Pattern[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    if (line.endsWith("/**") && !line.slice(0, -3).includes("*")) {
      patterns.push({ kind: "folder", prefix: line.slice(0, -2) });
    } else if (!line.includes("*")) {
      patterns.push({ kind: "file", path: line });
    } else {
      throw new Error(`Unsupported pattern in .github/ai-related-paths.txt: ${line}`);
    }
  }
  return patterns;
}

export function matches(path: string, pattern: Pattern): boolean {
  return pattern.kind === "folder" ? path.startsWith(pattern.prefix) : path === pattern.path;
}

/** The changed files that either copy of the list names. */
export function aiRelatedFiles(changedFiles: string[], ...lists: Pattern[][]): string[] {
  const patterns = lists.flat();
  return changedFiles.filter((file) => patterns.some((pattern) => matches(file, pattern)));
}

export interface TestRun {
  status: string;
  answer_model: string;
  grader_model: string;
  /** T062: this run's grader flags with no owner decision yet. */
  undecided_flags: number;
  /** T042: the run's saved label-pointer rate (0 to 1); null or absent if none was saved. */
  pointer_rate?: number | null;
}

/** T062: "1 grader flag needs your decision", "3 grader flags need your decision". */
export function undecidedFlagsMessage(count: number): string {
  return count === 1
    ? "1 grader flag needs your decision"
    : `${count} grader flags need your decision`;
}

export interface Models {
  answer: string;
  grader: string;
}

export type GateResult = { pass: true; message: string } | { pass: false; message: string };

export function decideGate(input: {
  aiFiles: string[];
  runs: TestRun[];
  models: Models;
}): GateResult {
  const { aiFiles, runs, models } = input;
  if (aiFiles.length === 0) {
    return { pass: true, message: "No AI-related files changed. No AI test run needed." };
  }
  return checkRuns(runs, models, MESSAGES.noRun);
}

/** The run check shared by ai-gate and the release check. */
function checkRuns(runs: TestRun[], models: Models, noRunMessage: string): GateResult {
  const passed = runs.filter((run) => run.status === "passed");
  const matching = passed.find(
    (run) => run.answer_model === models.answer && run.grader_model === models.grader,
  );
  if (matching) {
    // Part 2: flags from every run for this commit (passed, failed, incomplete) must be decided.
    const undecided = runs.reduce((sum, run) => sum + run.undecided_flags, 0);
    if (undecided > 0) return { pass: false, message: undecidedFlagsMessage(undecided) };
    return { pass: true, message: "A passing AI test run with the configured models exists." };
  }
  if (passed.length > 0) return { pass: false, message: MESSAGES.modelMismatch };
  if (runs.some((run) => run.status === "incomplete")) {
    return { pass: false, message: MESSAGES.incomplete };
  }
  if (runs.some((run) => run.status === "failed")) {
    return { pass: false, message: MESSAGES.failed };
  }
  return { pass: false, message: noRunMessage };
}

/** T074: may this tag be released? (Publishing is T074b.) */
export function decideRelease(input: {
  pusher: string;
  onMain: boolean;
  runs: TestRun[];
  models: Models;
}): GateResult {
  if (input.pusher !== OWNER) return { pass: false, message: MESSAGES.notOwner };
  if (!input.onMain) return { pass: false, message: MESSAGES.notOnMain };
  const result = checkRuns(input.runs, input.models, MESSAGES.noRunRelease);
  if (!result.pass) return result;

  // T042: the pointer rate of every passing run with the configured models.
  const rates = input.runs
    .filter(
      (run) =>
        run.status === "passed" &&
        run.answer_model === input.models.answer &&
        run.grader_model === input.models.grader,
    )
    .map((run) => run.pointer_rate);
  if (rates.some((rate) => rate === null || rate === undefined || !Number.isFinite(rate))) {
    return { pass: false, message: MESSAGES.pointerRateMissing };
  }
  if (Math.max(...(rates as number[])) > RELEASE_POINTER_RATE_LIMIT) {
    return { pass: false, message: MESSAGES.pointerRateHigh };
  }
  return result;
}
