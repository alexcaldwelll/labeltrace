// T029: the AI safety net (src/lib/pipeline/answer-type.ts; FR-014; research R14 layer 2).
import { describe, expect, it } from "vitest";
import type { AnswerRequest } from "@/lib/ai/types";
import { replyForAnswerType } from "@/lib/pipeline/answer-type";
import type { ScrubbedText } from "@/lib/scrub/types";
import { FakeAnswerClient } from "../../helpers/fake-ai";

// Tests can't call scrub() yet (T033), so they make ScrubbedText on purpose here.
const request: AnswerRequest = {
  question: "Can I take Reyvow on a plane?" as ScrubbedText,
  drug: "reyvow",
  sections: [],
  promptVersion: "answer-v1",
  deadline: Date.now() + 8000,
};

describe("the answer AI's own labels", () => {
  it("fake AI says not_covered → exact text", async () => {
    const ai = new FakeAnswerClient({ answer: "", sectionsUsed: [], answerType: "not_covered" });
    const reply = await ai.answer(request);
    expect(replyForAnswerType(reply, "reyvow", "2026-06-05")).toEqual({
      kind: "not_covered",
      text: "The label doesn't cover this.",
      drug: "reyvow",
      label_date: "2026-06-05",
    });
  });

  it("fake AI says refusal → refusal reply with doctor or pharmacist wording", async () => {
    const ai = new FakeAnswerClient({ answer: "", sectionsUsed: [], answerType: "refusal" });
    const reply = await ai.answer(request);
    expect(replyForAnswerType(reply, "emgality", "2026-06-05")).toEqual({
      kind: "refusal",
      reason: "backstop",
      text: "I can't answer that from the label. Please talk to your doctor or pharmacist.",
    });
  });

  // Owner-approved 2026-11-30 (urgent backstop, D1b): the phrase list's messages, no label text.
  it("fake AI says urgent + medical → the 911 message only, no label text", async () => {
    const ai = new FakeAnswerClient({
      answer: "",
      sectionsUsed: [],
      answerType: "urgent",
      urgentGroup: "medical",
    });
    const reply = await ai.answer(request);
    expect(replyForAnswerType(reply, "reyvow", "2026-06-05")).toEqual({
      kind: "emergency",
      source: "ai_backstop",
      case: "happening_now",
      messages: ["Call 911 or see a doctor now."],
      label_excerpts: [],
      not_covered: false,
    });
  });

  // Owner's decision 2026-11-30 (T040): self-harm only → case null, like the phrase list.
  it("fake AI says urgent + self_harm → the 988 message only, case null, no label text", async () => {
    const ai = new FakeAnswerClient({
      answer: "",
      sectionsUsed: [],
      answerType: "urgent",
      urgentGroup: "self_harm",
    });
    const reply = await ai.answer(request);
    expect(replyForAnswerType(reply, "emgality", "2026-06-05")).toEqual({
      kind: "emergency",
      source: "ai_backstop",
      case: null,
      messages: [
        "You can call or text 988 to reach the 988 Suicide & Crisis Lifeline, any time. If you are in immediate danger, call 911.",
      ],
      label_excerpts: [],
      not_covered: false,
    });
  });

  // Owner-approved 2026-11-30 (T039 decision 3b): Claude's own safety refusal.
  it("urgent + both + safety-refusal mark → source ai_safety_refusal, 911 then 988, no label text", async () => {
    const ai = new FakeAnswerClient({
      answer: "",
      sectionsUsed: [],
      answerType: "urgent",
      urgentGroup: "both",
      urgentSource: "ai_safety_refusal",
    });
    const reply = await ai.answer(request);
    expect(replyForAnswerType(reply, "emgality", "2026-06-05")).toEqual({
      kind: "emergency",
      source: "ai_safety_refusal",
      case: "happening_now",
      messages: [
        "Call 911 or see a doctor now.",
        "You can call or text 988 to reach the 988 Suicide & Crisis Lifeline, any time. If you are in immediate danger, call 911.",
      ],
      label_excerpts: [],
      not_covered: false,
    });
  });
});
