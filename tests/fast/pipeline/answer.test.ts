// T040: the normal answer path (src/lib/pipeline/answer.ts, src/lib/pipeline/ask.ts;
// research R13; FR-015–FR-018, FR-052, FR-053, FR-056, FR-057). The answer AI is a fake
// with delays the test controls; the clock is Vitest's fake clock. Owner-approved tests,
// 2026-11-30.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnswerReply, AnswerRequest } from "@/lib/ai/types";
import type { GetLabel } from "@/lib/emergency/respond";
import { MSG_911, MSG_988 } from "@/lib/emergency/phrases";
import type { CurrentLabel, Drug } from "@/lib/labels/store";
import { readingGrade } from "@/lib/checks/reading-level";
import { ask, TRY_AGAIN_TEXT, type AskReply } from "@/lib/pipeline/ask";
import { FakeAnswerClient } from "../../helpers/fake-ai";

const DATE = "2026-06-05";

const label = (drug: Drug): CurrentLabel => ({
  drug,
  labelId: `${drug}-id`,
  setId: `${drug}-set`,
  labelDate: DATE,
  sections: [
    {
      field_key: "dosage_and_administration",
      display_name: "Dosage and Administration",
      text: "Give the injection under the skin once a month. Administration is by a prefilled pen.",
    },
    {
      field_key: "adverse_reactions",
      display_name: "Adverse Reactions",
      text: "Injection site pain and injection site reactions were the most common adverse reactions.",
    },
    {
      field_key: "storage_and_handling",
      display_name: "Storage and Handling",
      text: "Store in a refrigerator.",
    },
  ],
});
const getLabel: GetLabel = async (drug) => ({ found: true, label: label(drug) });

const QUESTION = "Does Emgality cause injection site pain?";
const GOOD = "Yes. The label says pain where the shot goes in is the most common side effect.";
const TOO_LONG = Array.from({ length: 130 }, () => "word").join(" ");
const HARD =
  "Serious allergic reactions, such as trouble breathing and hives, have been reported after treatment, sometimes appearing several days after the injection. If a serious allergic reaction happens, treatment should be stopped and appropriate medical care should be started right away.";

const normal = (answer: string, sectionsUsed = ["Adverse Reactions"]): AnswerReply => ({
  answer,
  sectionsUsed,
  answerType: "normal",
});

/** A fake AI that gives `replies` in order, each after `delayMs`. */
function scripted(steps: { reply: AnswerReply | "throw"; delayMs?: number }[]) {
  let i = 0;
  return new FakeAnswerClient(async () => {
    const step = steps[Math.min(i++, steps.length - 1)]!;
    if (step.delayMs) await new Promise((resolve) => setTimeout(resolve, step.delayMs));
    if (step.reply === "throw") throw new Error("AI down");
    return step.reply;
  });
}

/** Runs ask() on the fake clock. */
async function run(question: string, ai: FakeAnswerClient) {
  const pending = ask(question, { getLabel, answerAI: ai });
  await vi.advanceTimersByTimeAsync(30_000);
  return { reply: await pending, ai };
}

// The time the reply came back, measured by a stamp the fake AI can't see.
async function timed(question: string, ai: FakeAnswerClient) {
  const start = Date.now();
  let doneAt = 0;
  const pending = ask(question, { getLabel, answerAI: ai }).then((reply) => {
    doneAt = Date.now();
    return reply;
  });
  await vi.advanceTimersByTimeAsync(30_000);
  return { reply: await pending, elapsed: doneAt - start };
}

const answerCalls = (ai: FakeAnswerClient): AnswerRequest[] =>
  ai.calls.filter((call) => call.promptVersion === "answer-v2");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

const items = (reply: AskReply) => (reply.kind === "answer" ? reply.answers : []);

describe("the task's tests", () => {
  it("a too-long first answer, then a good one → the good one, as type ai", async () => {
    const { reply, ai } = await run(
      QUESTION,
      scripted([{ reply: normal(TOO_LONG) }, { reply: normal(GOOD) }]),
    );
    expect(answerCalls(ai)).toHaveLength(2);
    expect(items(reply)).toEqual([
      {
        drug: "emgality",
        type: "ai",
        text: GOOD,
        sections: ["Adverse Reactions"],
        label_date: DATE,
      },
    ]);
  });

  it("bad twice → label pointer with the cited section, date, and link; never 'doesn't cover'", async () => {
    const { reply } = await run(QUESTION, scripted([{ reply: normal(HARD) }]));
    const [item] = items(reply);
    expect(item).toMatchObject({
      type: "label_pointer",
      sections: ["Adverse Reactions"],
      label_date: DATE,
      link: "/label/emgality#adverse_reactions",
    });
    expect(item!.text).not.toContain("doesn't cover");
  });

  it("bad once with only 2 seconds left → label pointer, no second AI call", async () => {
    const { reply, ai } = await run(
      QUESTION,
      scripted([{ reply: normal(TOO_LONG), delayMs: 7000 }]),
    );
    expect(answerCalls(ai)).toHaveLength(1);
    expect(items(reply)[0]).toMatchObject({ type: "label_pointer" });
  });

  it("the AI cites only a made-up section → the pointer names the top search section", async () => {
    const { reply } = await run(
      QUESTION,
      scripted([{ reply: normal(GOOD, ["Side Effects Overview"]) }]),
    );
    expect(items(reply)[0]).toMatchObject({
      type: "label_pointer",
      sections: ["Adverse Reactions"],
      link: "/label/emgality#adverse_reactions",
    });
  });

  it("the first call times out → try_again, nothing made up", async () => {
    const { reply } = await run(QUESTION, scripted([{ reply: normal(GOOD), delayMs: 20_000 }]));
    expect(reply).toMatchObject({ kind: "try_again", text: TRY_AGAIN_TEXT });
  });

  it("both drugs → two items, and the two AI calls overlap in time", async () => {
    const ai = scripted([{ reply: normal(GOOD), delayMs: 3000 }]);
    const { reply, elapsed } = await timed(
      "Does Emgality or Reyvow cause injection site pain?",
      ai,
    );
    expect(items(reply).map((item) => item.drug)).toEqual(["emgality", "reyvow"]);
    expect(answerCalls(ai)).toHaveLength(2);
    expect(elapsed).toBeLessThan(4000); // ≈ the slower call (3 s), not the sum (6 s)
  });

  it("every reply is sent before 9 seconds", async () => {
    for (const steps of [
      [{ reply: normal(GOOD), delayMs: 20_000 }],
      [
        { reply: normal(TOO_LONG), delayMs: 5000 },
        { reply: normal(GOOD), delayMs: 20_000 },
      ],
      [{ reply: normal(GOOD), delayMs: 8000 }],
    ] as const) {
      const { elapsed } = await timed(QUESTION, scripted([...steps]));
      expect(elapsed).toBeLessThan(9000);
    }
  });
});

describe("the pointer's exact wording (owner, 2026-11-30)", () => {
  it("says the section may answer this, with its name and date", async () => {
    const { reply } = await run(QUESTION, scripted([{ reply: normal(HARD) }]));
    expect(items(reply)[0]!.text).toBe(
      "I couldn't put this into plain language reliably. The Adverse Reactions section of the label (dated June 5, 2026) may answer this.",
    );
  });
});

describe("urgent and the other T040 notes", () => {
  const urgent = (group: "medical" | "self_harm" | "both"): AnswerReply => ({
    answer: "",
    sectionsUsed: [],
    answerType: "urgent",
    urgentGroup: group,
  });

  it("urgent on the first try → emergency reply, no retry", async () => {
    const { reply, ai } = await run(QUESTION, scripted([{ reply: urgent("medical") }]));
    expect(answerCalls(ai)).toHaveLength(1);
    expect(reply).toMatchObject({
      kind: "emergency",
      source: "ai_backstop",
      case: "happening_now",
      messages: [MSG_911],
      label_excerpts: [],
    });
  });

  it("urgent on the retry → still an emergency reply", async () => {
    const { reply } = await run(
      QUESTION,
      scripted([{ reply: normal(TOO_LONG) }, { reply: urgent("medical") }]),
    );
    expect(reply).toMatchObject({ kind: "emergency", messages: [MSG_911] });
  });

  it("urgent for one of two drugs → one emergency reply", async () => {
    const ai = new FakeAnswerClient((request) =>
      request.drug === "reyvow" ? urgent("medical") : normal(GOOD),
    );
    const { reply } = await run("Does Emgality or Reyvow cause injection site pain?", ai);
    expect(reply).toMatchObject({ kind: "emergency", messages: [MSG_911] });
  });

  it("self-harm-only urgent → case null and the 988 message only", async () => {
    const { reply } = await run(QUESTION, scripted([{ reply: urgent("self_harm") }]));
    expect(reply).toMatchObject({ kind: "emergency", case: null, messages: [MSG_988] });
  });

  it("Claude's safety refusal → source ai_safety_refusal", async () => {
    const { reply } = await run(
      QUESTION,
      scripted([{ reply: { ...urgent("both"), urgentSource: "ai_safety_refusal" } }]),
    );
    expect(reply).toMatchObject({
      kind: "emergency",
      source: "ai_safety_refusal",
      messages: [MSG_911, MSG_988],
    });
  });

  it("no section found → the AI is still called with no sections; normal → not covered", async () => {
    const ai = scripted([{ reply: normal(GOOD) }]);
    const { reply } = await run("Can I drink coffee with Emgality?", ai);
    expect(answerCalls(ai)[0]!.sections).toEqual([]);
    expect(reply).toMatchObject({
      kind: "not_covered",
      text: "The label doesn't cover this.",
      drug: "emgality",
      label_date: DATE,
    });
  });

  it("no section found, urgent → emergency reply", async () => {
    const { reply } = await run(
      "Can I drink coffee with Emgality?",
      scripted([{ reply: urgent("medical") }]),
    );
    expect(reply).toMatchObject({ kind: "emergency", messages: [MSG_911] });
  });

  it("a misspelled drug name → the item carries typed_as", async () => {
    const { reply } = await run(
      "Does Emgalty cause injection site pain?",
      scripted([{ reply: normal(GOOD) }]),
    );
    expect(items(reply)[0]).toMatchObject({ type: "ai", typed_as: "Emgalty" });
  });
});

describe("decisions 2–4 and 7 (owner, 2026-11-30)", () => {
  it("(2a) both drugs, one not covered → a not_covered item next to the answer", async () => {
    const ai = new FakeAnswerClient((request) =>
      request.drug === "reyvow"
        ? { answer: "", sectionsUsed: [], answerType: "not_covered" }
        : normal(GOOD),
    );
    const { reply } = await run("Does Emgality or Reyvow cause injection site pain?", ai);
    expect(items(reply).map((item) => [item.drug, item.type])).toEqual([
      ["emgality", "ai"],
      ["reyvow", "not_covered"],
    ]);
    expect(items(reply)[1]).toMatchObject({
      text: "The label doesn't cover this.",
      sections: [],
      label_date: DATE,
    });
  });

  it("(3) both drugs, one drug's first call times out → try_again", async () => {
    const ai = new FakeAnswerClient(async (request) => {
      if (request.drug === "reyvow") await new Promise((r) => setTimeout(r, 20_000));
      return normal(GOOD);
    });
    const { reply } = await run("Does Emgality or Reyvow cause injection site pain?", ai);
    expect(reply).toMatchObject({ kind: "try_again" });
  });

  it("(4) both drugs, one says refusal → the backstop refusal", async () => {
    const ai = new FakeAnswerClient((request) =>
      request.drug === "reyvow"
        ? { answer: "", sectionsUsed: [], answerType: "refusal" }
        : normal(GOOD),
    );
    const { reply } = await run("Does Emgality or Reyvow cause injection site pain?", ai);
    expect(reply).toMatchObject({ kind: "refusal", reason: "backstop" });
  });

  it("(7) the real answer AI can't start → try_again", async () => {
    const reply = await ask(QUESTION, { getLabel });
    expect(reply).toMatchObject({ kind: "try_again", text: TRY_AGAIN_TEXT });
  });

  it("the retry times out → label pointer", async () => {
    const { reply } = await run(
      QUESTION,
      scripted([{ reply: normal(TOO_LONG) }, { reply: normal(GOOD), delayMs: 20_000 }]),
    );
    expect(items(reply)[0]).toMatchObject({ type: "label_pointer" });
  });
});

// 2A (owner-approved 2026-12-01): the retry carries the app's note about the failed check.
describe("retry note (2A)", () => {
  it("the retry request carries the note with the measured grade and the limit; the first has none", async () => {
    const { ai } = await run(
      QUESTION,
      scripted([{ reply: normal(HARD) }, { reply: normal(GOOD) }]),
    );
    const [first, second] = answerCalls(ai);
    expect(first!.retryNote).toBeUndefined();
    expect(second!.retryNote).toBe(
      `A note from the app: your last answer was reading grade ${readingGrade(HARD).toFixed(1)}, and the limit is 9. Use shorter sentences and simpler words.`,
    );
  });

  it("the note never holds question or answer text", async () => {
    const { ai } = await run(
      QUESTION,
      scripted([{ reply: normal(HARD) }, { reply: normal(GOOD) }]),
    );
    const note = answerCalls(ai)[1]!.retryNote!;
    for (const piece of ["injection site pain", "Emgality", "allergic reactions", "hives"]) {
      expect(note).not.toContain(piece);
    }
  });
});

// Proposal 6 (owner-approved 2026-12-01): an answer for one drug that names the other
// drug (brand or generic) fails the checks, like a bad citation.
describe("the other-drug check", () => {
  const NAMES_REYVOW = "The label says pain where the shot goes in is common. Reyvow is different.";

  it("an Emgality answer naming Reyvow, then a clean one → the clean one, and the retry carries the note", async () => {
    const { reply, ai } = await run(
      QUESTION,
      scripted([{ reply: normal(NAMES_REYVOW) }, { reply: normal(GOOD) }]),
    );
    expect(items(reply)[0]).toMatchObject({ type: "ai", text: GOOD });
    expect(answerCalls(ai)[1]!.retryNote).toBe(
      "A note from the app: your last answer talked about Reyvow. Answer only about Emgality.",
    );
  });

  it("it names Reyvow twice → a label pointer", async () => {
    const { reply } = await run(QUESTION, scripted([{ reply: normal(NAMES_REYVOW) }]));
    expect(items(reply)[0]).toMatchObject({ type: "label_pointer" });
  });

  it("a Reyvow answer naming galcanezumab fails too (the generic name counts)", async () => {
    const { reply, ai } = await run(
      "Does Reyvow cause injection site pain?",
      scripted([
        { reply: normal("Pain is common. Galcanezumab is another medicine.") },
        { reply: normal(GOOD) },
      ]),
    );
    expect(items(reply)[0]).toMatchObject({ drug: "reyvow", type: "ai", text: GOOD });
    expect(answerCalls(ai)[1]!.retryNote).toBe(
      "A note from the app: your last answer talked about Emgality. Answer only about Reyvow.",
    );
  });

  it("an answer that names only its own drug passes", async () => {
    const { reply, ai } = await run(
      QUESTION,
      scripted([{ reply: normal("Emgality can cause pain where the shot goes in.") }]),
    );
    expect(items(reply)[0]).toMatchObject({ type: "ai" });
    expect(answerCalls(ai)).toHaveLength(1);
  });

  it("both drugs: each item names only its own drug, or it becomes a pointer", async () => {
    const ai = new FakeAnswerClient((request) =>
      request.drug === "emgality" ? normal(NAMES_REYVOW) : normal(GOOD),
    );
    const { reply } = await run("Does Emgality or Reyvow cause injection site pain?", ai);
    expect(items(reply).map((item) => [item.drug, item.type])).toEqual([
      ["emgality", "label_pointer"],
      ["reyvow", "ai"],
    ]);
  });
});
