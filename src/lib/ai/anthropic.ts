// T039: the real answer AI client (Anthropic; research R13).
//
// It writes one answer with the answer-v2 or dosing-v2 prompt (owner-approved 2026-12-01; the v1 prompts are kept as the record) and returns T037's
// answer shape. Owner's decisions, 2026-11-30:
// - The question goes in only as ScrubbedText (AnswerRequest), so raw text can't reach
//   the AI; a plain string doesn't compile.
// - The model comes only from src/config/models.ts (ANSWER_MODEL); nothing can pass in
//   another one.
// - Deadline: each call's timeout is the time left until request.deadline minus 0.5
//   seconds (kept back for the reply and the log). With no time left, it fails at once.
// - The SDK's own retries are off (decision 1): the pipeline retries once itself, only
//   when 3 seconds are left (T040).
// - Thinking stays on, with effort "low" (decision 2).
// - Claude's own safety refusal (stop_reason "refusal") is returned as "urgent" with
//   group "both" and source "ai_safety_refusal" (decision 3b): the person sees the 911
//   and 988 messages, the safe choice when we don't know why Claude declined.
// - Nothing here logs anything. Errors carry a fixed message and at most the HTTP
//   status, never the SDK's message, the question, or the answer.
//
// The "server-only" line makes the build fail if browser code imports this file, so the
// Anthropic key can never be sent to a user's browser.
import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { ANSWER_MODEL } from "@/config/models";
import { parseAnswerOutput } from "@/lib/ai/answer-schema";
import type { AnswerClient, AnswerReply, AnswerRequest } from "@/lib/ai/types";
import type { Drug } from "@/lib/labels/store";
import {
  ANSWER_PROMPT_VERSION,
  answerInstructions,
  buildAnswerInput,
} from "@/lib/prompts/answer-v2";
import {
  DOSING_PROMPT_VERSION,
  buildDosingInput,
  dosingInstructions,
} from "@/lib/prompts/dosing-v2";

/** Kept back from each call for building the reply and saving the log row (R13). */
export const RESERVE_MS = 500;
/** Room for a 120-word answer plus its thinking. */
export const ANSWER_MAX_TOKENS = 2000;

/** The call ran out of time (or no time was left). T040 turns this into try_again. */
export class AnswerTimeoutError extends Error {
  constructor() {
    super("The answer AI ran out of time.");
    this.name = "AnswerTimeoutError";
  }
}

/** Any other failure. Never holds the question, the answer, or the SDK's message. */
export class AnswerAIError extends Error {
  constructor(what: string) {
    super(`The answer AI failed: ${what}.`);
    this.name = "AnswerAIError";
  }
}

const DRUG_NAMES: Readonly<Record<Drug, string>> = { emgality: "Emgality", reyvow: "Reyvow" };

/** T037's answer shape as a JSON schema, field for field; all required, nothing extra. */
export const ANSWER_JSON_SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string" },
    sections_used: { type: "array", items: { type: "string" } },
    answer_type: { type: "string", enum: ["normal", "not_covered", "refusal", "urgent"] },
    urgent_group: {
      anyOf: [{ type: "string", enum: ["medical", "self_harm", "both"] }, { type: "null" }],
    },
  },
  required: ["answer", "sections_used", "answer_type", "urgent_group"],
  additionalProperties: false,
} as const;

/** The instructions and the material for one request. */
function promptFor(request: AnswerRequest): { system: string; input: string } {
  if (request.promptVersion === ANSWER_PROMPT_VERSION) {
    return {
      system: answerInstructions(request.drug),
      input: buildAnswerInput(request.question, request.sections, request.retryNote),
    };
  }
  if (request.promptVersion === DOSING_PROMPT_VERSION) {
    const section = request.sections[0];
    if (!section) throw new AnswerAIError("no section for the dosing summary");
    return {
      system: dosingInstructions(DRUG_NAMES[request.drug]),
      input: buildDosingInput(section),
    };
  }
  throw new AnswerAIError("unknown prompt version");
}

/** Creates the answer client. Throws if the model settings or the API key are wrong. */
export function createAnswerClient(): AnswerClient {
  const model: string = ANSWER_MODEL.id;
  const company: string = ANSWER_MODEL.company;
  if (company !== "anthropic") {
    throw new Error(`The answer model must come from Anthropic; it is "${company}".`);
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set, so the answer AI can't start.");
  }
  const client = new Anthropic({ apiKey, maxRetries: 0 });

  return {
    async answer(request: AnswerRequest): Promise<AnswerReply> {
      const { system, input } = promptFor(request);
      const timeout = request.deadline - Date.now() - RESERVE_MS;
      if (timeout <= 0) throw new AnswerTimeoutError();

      let response: Anthropic.Message;
      try {
        response = await client.messages.create(
          {
            model,
            max_tokens: ANSWER_MAX_TOKENS,
            system,
            messages: [{ role: "user", content: input }],
            output_config: {
              effort: "low",
              format: { type: "json_schema", schema: ANSWER_JSON_SCHEMA },
            },
          },
          { timeout },
        );
      } catch (error) {
        if (error instanceof Anthropic.APIConnectionTimeoutError) throw new AnswerTimeoutError();
        if (error instanceof Anthropic.APIError && typeof error.status === "number") {
          throw new AnswerAIError(`HTTP ${error.status}`);
        }
        throw new AnswerAIError("the request didn't complete");
      }

      // Decision 3b: Claude's own safety refusal → urgent, both groups, its own source.
      if (response.stop_reason === "refusal") {
        return {
          answer: "",
          sectionsUsed: [],
          answerType: "urgent",
          urgentGroup: "both",
          urgentSource: "ai_safety_refusal",
        };
      }
      if (response.stop_reason !== "end_turn") {
        throw new AnswerAIError(`stopped early (${response.stop_reason ?? "no reason"})`);
      }

      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("");
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new AnswerAIError("the reply was not valid JSON");
      }
      try {
        return parseAnswerOutput(raw);
      } catch {
        throw new AnswerAIError("the reply had the wrong shape");
      }
    },
  };
}
