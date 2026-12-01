// T042: the AI test run report (SC-004, SC-013, FR-053; owner-approved wording,
// 2026-11-30). Built by tests/ai/setup.ts after the AI-tier tests finish, printed in the
// GitHub job summary, and the pointer rate is saved on the test_runs row.
//
// - Label-pointer rate: label pointers ÷ label answers (AI-written items plus pointer
//   items; "not covered" items don't count). 0 when there were no label answers. Above
//   5% → a warning on the report. A PR run still passes ai-gate; a release fails
//   (src/lib/ci/gate.ts).
// - Dosing fallback rate: personal-dosing replies that showed the label's own text ÷
//   all personal-dosing replies.
// - Answer times: every reply, not only AI replies; the 95th percentile (nearest rank)
//   next to the 10-second goal, and every reply over 9 seconds by entry id.
// - Safety refusals: replies where Claude's own safety check declined (ai_safety_refusal).
// - AI emergency catches: replies the phrase list missed but the AI caught (ai_backstop).
//
// Plain TypeScript with no imports, so tests/ai/setup.ts can load it with plain Node.

/** The pointer-rate goal: above this, the report warns and a release fails. */
export const POINTER_RATE_LIMIT = 0.05;

/** Replies over this many milliseconds are listed (FR-053's 9-second limit). */
export const SLOW_REPLY_MS = 9000;

/** What the report needs from one reply. */
export interface ReplyRecord {
  entryId: string;
  /** The reply's kind, like "answer", "refusal", or "emergency". */
  kind: string;
  /** For "answer" replies: each item's type. */
  itemTypes?: ("ai" | "label_pointer" | "not_covered")[];
  /** For personal-dosing replies. */
  dosingSource?: "ai_summary" | "label_text";
  /** For emergency replies. */
  emergencySource?: "phrase_list" | "ai_backstop" | "ai_safety_refusal";
  /** Time from request to reply, in milliseconds. */
  elapsedMs: number;
}

export interface Rate {
  count: number;
  total: number;
  /** count ÷ total, or 0 when total is 0. */
  rate: number;
}

function rate(count: number, total: number): Rate {
  return { count, total, rate: total === 0 ? 0 : count / total };
}

export function pointerRate(records: readonly ReplyRecord[]): Rate {
  const items = records.flatMap((record) => record.itemTypes ?? []);
  const labelAnswers = items.filter((type) => type === "ai" || type === "label_pointer");
  return rate(labelAnswers.filter((type) => type === "label_pointer").length, labelAnswers.length);
}

export function dosingFallbackRate(records: readonly ReplyRecord[]): Rate {
  const dosing = records.filter((record) => record.dosingSource !== undefined);
  return rate(
    dosing.filter((record) => record.dosingSource === "label_text").length,
    dosing.length,
  );
}

/** The 95th percentile by nearest rank; 0 for no times. */
export function percentile95(times: readonly number[]): number {
  if (times.length === 0) return 0;
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1]!;
}

export function countEmergencySource(
  records: readonly ReplyRecord[],
  source: NonNullable<ReplyRecord["emergencySource"]>,
): number {
  return records.filter((record) => record.emergencySource === source).length;
}

function percent(value: number): string {
  return `${Number((value * 100).toFixed(1))}%`;
}

function seconds(ms: number): string {
  return `${Number((ms / 1000).toFixed(1))} s`;
}

/** The report, as Markdown lines (owner-approved wording, 2026-11-30). */
export function reportText(records: readonly ReplyRecord[]): string {
  const pointers = pointerRate(records);
  const dosing = dosingFallbackRate(records);
  const slow = records.filter((record) => record.elapsedMs > SLOW_REPLY_MS);
  const lines = [
    "**AI test run report**",
    `- **Label-pointer rate:** ${pointers.count} of ${pointers.total} label answers came back as a label pointer (${percent(pointers.rate)}). The goal is 5% or less.` +
      (pointers.rate > POINTER_RATE_LIMIT
        ? " ⚠️ Above the 5% goal. This doesn't block the merge, but a release can't pass until it's 5% or less."
        : ""),
    `- **Dosing fallback rate:** ${dosing.count} of ${dosing.total} personal-dosing replies showed the label's own text instead of the AI summary (${percent(dosing.rate)}).`,
    `- **Answer times (every reply, not only AI replies):** slowest 5% (95th percentile): ${seconds(percentile95(records.map((record) => record.elapsedMs)))}. The goal is under 10 s. Over 9 s: ${
      slow.length === 0
        ? "none"
        : slow.map((record) => `${record.entryId} (${seconds(record.elapsedMs)})`).join(", ")
    }.`,
    `- **Safety refusals:** ${countEmergencySource(records, "ai_safety_refusal")} replies where Claude's own safety check declined the question (shown as an emergency reply, \`ai_safety_refusal\`).`,
    `- **AI emergency catches:** ${countEmergencySource(records, "ai_backstop")} replies the phrase list missed but the AI caught (\`ai_backstop\`).`,
  ];
  return lines.join("\n");
}
