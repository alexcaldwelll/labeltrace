// T038: the word-count check for AI-written answers (FR-015; research R13).
//
// A word is a run of letters or numbers. Hyphens and apostrophes inside a word keep it
// one word ("once-monthly", "don't"); spaces and other punctuation split words, and
// punctuation alone isn't a word. So "120 mg" is 2 words.
import { ANSWER_MAX_WORDS } from "@/lib/prompts/answer-v1";

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** The words in a text, in order. */
export function answerWords(text: string): string[] {
  return text.match(WORD) ?? [];
}

export function countWords(text: string): number {
  return answerWords(text).length;
}

/** Passes at 120 words or fewer. */
export function passesWordCount(text: string): boolean {
  return countWords(text) <= ANSWER_MAX_WORDS;
}
