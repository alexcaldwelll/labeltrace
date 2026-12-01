// T039: the real answer AI client (src/lib/ai/anthropic.ts). The Anthropic SDK is
// replaced by a fake, so no AI calls are made. Owner-approved tests, 2026-11-30.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnswerRequest } from "@/lib/ai/types";
import { serverLog } from "@/lib/log/server-log";
import { answerInstructions, buildAnswerInput } from "@/lib/prompts/answer-v1";
import { buildDosingInput, DOSING_REQUEST, dosingInstructions } from "@/lib/prompts/dosing-v1";
import { appText, type ScrubbedText } from "@/lib/scrub/types";

// The fake SDK: records each request and its options, and replies as `next` says.
type Call = { body: Record<string, unknown>; options: { timeout?: number } };
const calls: Call[] = [];
const constructed: Record<string, unknown>[] = [];
const next: { reply: () => Promise<unknown> } = { reply: async () => ({}) };

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status: number | undefined;
    constructor(status?: number) {
      super("SDK error text that may echo the request");
      this.status = status;
    }
  }
  class APIConnectionError extends APIError {}
  class APIConnectionTimeoutError extends APIConnectionError {}
  class FakeAnthropic {
    static APIError = APIError;
    static APIConnectionError = APIConnectionError;
    static APIConnectionTimeoutError = APIConnectionTimeoutError;
    messages = {
      create: async (body: Record<string, unknown>, options: { timeout?: number }) => {
        calls.push({ body, options });
        return next.reply();
      },
    };
    constructor(options: Record<string, unknown>) {
      constructed.push(options);
    }
  }
  return { default: FakeAnthropic };
});

const QUESTION = "Hi, I'm [NAME]. Does Emgality cause injection site pain?" as ScrubbedText;
const SECTION = {
  field_key: "adverse_reactions",
  display_name: "Adverse Reactions",
  text: "Injection site reactions were the most common adverse reaction.",
};
const ANSWER_TEXT = "The label says pain where the shot was given is the most common side effect.";

function request(overrides: Partial<AnswerRequest> = {}): AnswerRequest {
  return {
    question: QUESTION,
    drug: "emgality",
    sections: [SECTION],
    promptVersion: "answer-v1",
    deadline: Date.now() + 8000,
    ...overrides,
  };
}

function replyWith(output: unknown, stop_reason = "end_turn") {
  return async () => ({
    stop_reason,
    content: [{ type: "text", text: JSON.stringify(output) }],
  });
}

const GOOD_OUTPUT = {
  answer: ANSWER_TEXT,
  sections_used: ["Adverse Reactions"],
  answer_type: "normal",
  urgent_group: null,
};

async function loadClient() {
  vi.doMock("server-only", () => ({}));
  return await import("@/lib/ai/anthropic");
}

beforeEach(() => {
  calls.length = 0;
  constructed.length = 0;
  next.reply = replyWith(GOOD_OUTPUT);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
});

afterEach(() => {
  vi.doUnmock("server-only");
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.resetModules();
});

describe("the task's tests", () => {
  it("a timeout becomes the error the pipeline turns into try_again", async () => {
    const { createAnswerClient, AnswerTimeoutError } = await loadClient();
    const Anthropic = (await import("@anthropic-ai/sdk")).default as unknown as {
      APIConnectionTimeoutError: new () => Error;
    };
    next.reply = async () => {
      throw new Anthropic.APIConnectionTimeoutError();
    };
    await expect(createAnswerClient().answer(request())).rejects.toBeInstanceOf(AnswerTimeoutError);
  });

  it("the timeout follows the deadline (time left minus 0.5 seconds)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    const { createAnswerClient } = await loadClient();
    await createAnswerClient().answer(request({ deadline: Date.now() + 6000 }));
    expect(calls[0]!.options.timeout).toBe(5500);
  });

  it("the model comes from src/config/models.ts", async () => {
    const { ANSWER_MODEL } = await import("@/config/models");
    const { createAnswerClient } = await loadClient();
    await createAnswerClient().answer(request());
    expect(calls[0]!.body.model).toBe(ANSWER_MODEL.id);
    expect(ANSWER_MODEL.id).toBe("claude-haiku-5-5");
  });

  it("a plain string doesn't compile as the question", async () => {
    const { createAnswerClient } = await loadClient();
    const client = createAnswerClient();
    const call = () =>
      client.answer({
        // @ts-expect-error: the question must be ScrubbedText, not a plain string.
        question: "Hi, I'm Jane Doe. Does Emgality cause injection site pain?",
        drug: "emgality",
        sections: [SECTION],
        promptVersion: "answer-v1",
        deadline: Date.now() + 8000,
      });
    expect(typeof call).toBe("function");
  });
});

describe("never logs the question or the answer (owner, 2026-11-30)", () => {
  it("no logging on success, timeout, or a bad reply, and no question or answer in errors", async () => {
    const spies = [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "info"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "error"),
      vi.spyOn(console, "debug"),
      vi.spyOn(serverLog, "info"),
      vi.spyOn(serverLog, "noQuestion"),
      vi.spyOn(serverLog, "error"),
    ];
    const { createAnswerClient } = await loadClient();
    const client = createAnswerClient();
    const Anthropic = (await import("@anthropic-ai/sdk")).default as unknown as {
      APIConnectionTimeoutError: new () => Error;
    };

    await client.answer(request());

    next.reply = async () => {
      throw new Anthropic.APIConnectionTimeoutError();
    };
    const timeout = await client.answer(request()).catch((error: Error) => error);

    next.reply = async () => ({
      stop_reason: "end_turn",
      content: [{ type: "text", text: `{"answer": "${ANSWER_TEXT}"` }],
    });
    const bad = await client.answer(request()).catch((error: Error) => error);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    for (const error of [timeout, bad]) {
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).not.toContain("injection site pain");
      expect(message).not.toContain(ANSWER_TEXT);
      expect(message).not.toContain("SDK error text");
    }
  });
});

describe("extra tests (owner-approved 2026-11-30)", () => {
  it("(a) a deadline that has already passed fails without calling the SDK", async () => {
    const { createAnswerClient, AnswerTimeoutError } = await loadClient();
    await expect(
      createAnswerClient().answer(request({ deadline: Date.now() + 400 })),
    ).rejects.toBeInstanceOf(AnswerTimeoutError);
    expect(calls).toHaveLength(0);
  });

  it("(b) the SDK is created with its own retries off", async () => {
    const { createAnswerClient } = await loadClient();
    createAnswerClient();
    expect(constructed[0]).toMatchObject({ maxRetries: 0 });
  });

  it("(c) each prompt version sends its own instructions and input", async () => {
    const { createAnswerClient } = await loadClient();
    const client = createAnswerClient();

    await client.answer(request());
    expect(calls[0]!.body.system).toBe(answerInstructions("emgality"));
    expect(calls[0]!.body.messages).toEqual([
      { role: "user", content: buildAnswerInput(QUESTION, [SECTION]) },
    ]);

    await client.answer(request({ question: appText(DOSING_REQUEST), promptVersion: "dosing-v1" }));
    expect(calls[1]!.body.system).toBe(dosingInstructions("Emgality"));
    expect(calls[1]!.body.messages).toEqual([{ role: "user", content: buildDosingInput(SECTION) }]);
  });

  it("(d) a reply in the wrong shape is an error", async () => {
    const { createAnswerClient, AnswerAIError } = await loadClient();
    next.reply = replyWith({ answer: ANSWER_TEXT, sections_used: [] });
    await expect(createAnswerClient().answer(request())).rejects.toBeInstanceOf(AnswerAIError);
  });

  it("(e) Claude's safety refusal → urgent, both groups, source ai_safety_refusal", async () => {
    const { createAnswerClient } = await loadClient();
    next.reply = async () => ({ stop_reason: "refusal", content: [] });
    expect(await createAnswerClient().answer(request())).toEqual({
      answer: "",
      sectionsUsed: [],
      answerType: "urgent",
      urgentGroup: "both",
      urgentSource: "ai_safety_refusal",
    });
  });

  it("(f) a missing ANTHROPIC_API_KEY stops the client from starting", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const { createAnswerClient } = await loadClient();
    expect(() => createAnswerClient()).toThrow("ANTHROPIC_API_KEY is not set");
  });
});
