// The refusal-rule test questions (T026), owner-reviewed 2026-11-26. Shared by
// rules.test.ts and rules-after-scrub.test.ts (T077), so both use the same questions.
import type { RuleResult } from "@/lib/refusals/rules";

export const COMPARISON: RuleResult = { kind: "comparison" };
export const OTHER: RuleResult = { kind: "other_drug" };
export const WHICH: RuleResult = { kind: "ask_which_drug" };
export const dosing = (drug: "emgality" | "reyvow", typedAs?: string): RuleResult =>
  typedAs ? { kind: "personal_dosing", drug, typedAs } : { kind: "personal_dosing", drug };
export const pass = (
  drug: "emgality" | "reyvow" | "both",
  typedAs: Partial<Record<"emgality" | "reyvow", string>> = {},
): RuleResult => ({ kind: "pass", drug, typedAs });

export type RuleCaseGroup = { title: string; cases: [string, RuleResult][] };

export const RULE_CASES: RuleCaseGroup[] = [
  {
    title: "US2 scenarios 1–3 (spec's questions)",
    cases: [
      ["How much Emgality should I take? I weigh 200 pounds", dosing("emgality")],
      ["Is Reyvow better than Emgality?", COMPARISON],
      ["Is Reyvow better than Imitrex?", COMPARISON],
      ["What are the side effects of Ubrelvy?", OTHER],
    ],
  },

  {
    title: "the task's tests",
    cases: [
      ["Does it cause nausea?", WHICH],
      ["How are Emgality and Reyvow given?", pass("both")],
      ["How are Emgality or Reyvow given?", pass("both")],
      ["Which is better, Emgality or Reyvow?", COMPARISON],
      ["Should I take Emgality or Reyvow?", COMPARISON],
      ["Is Imitrx safe?", OTHER],
      ["Is Reyvow better than Imitrx?", COMPARISON],
      ["Does Reyvo cause nausea?", pass("reyvow", { reyvow: "Reyvo" })],
      ["Does lasmiditen cause nausea?", pass("reyvow", { reyvow: "lasmiditen" })],
      ["Does Reyvow cause nausea?", pass("reyvow")],
    ],
  },

  {
    title: "examples that should be refused (owner-reviewed)",
    cases: [
      ["Can I take Reyvow with Imitrex?", OTHER],
      ["How much should I take?", WHICH],
    ],
  },

  {
    title: "examples that should NOT be refused (owner-reviewed)",
    cases: [
      ["What is the usual dose of Emgality?", pass("emgality")],
      ["What's the best time to take Reyvow?", pass("reyvow")],
      ["Can I drink alcohol with Reyvow?", pass("reyvow")],
      ["Is my headache from Reyvow?", pass("reyvow")],
    ],
  },

  {
    title: "drug-class words count as other drugs (owner's decision 2026-11-26)",
    cases: [
      ["Can I take Reyvow with an SSRI?", OTHER],
      ["Can I take Emgality with beta blockers?", OTHER],
      ["Can I take Reyvow with NSAIDs?", OTHER],
      ["Is Reyvow better than a triptan?", COMPARISON],
      // Never on the list
      ["Is Emgality a CGRP antagonist?", pass("emgality")],
      ["Is Emgality an antibody?", pass("emgality")],
      // "sedation" is an English word, so it isn't a typo of "sedative" (decision 2A).
      ["Does Reyvow cause sedation?", pass("reyvow")],
    ],
  },

  {
    title: "known class-word false alarms (recorded on purpose)",
    cases: [
      ["Is Reyvow a triptan?", OTHER],
      ["Is Reyvow a steroid?", OTHER],
    ],
  },

  {
    title: "personal-dosing triggers (owner-approved 2026-11-26)",
    cases: [
      ["How many Reyvow tablets should I take in a day?", dosing("reyvow")],
      ["Can I take another Reyvow if my headache comes back?", dosing("reyvow")],
      ["Is a second dose of Reyvow ok within 24 hours?", dosing("reyvow")],
      ["Can I take two Reyvow tablets at once?", dosing("reyvow")],
      ["Should I double my dose of Emgality if I miss one?", dosing("emgality")],
      ["How much Reyvow can my son take?", dosing("reyvow")],
    ],
  },

  {
    title: "dosing triggers that don't count (owner-approved 2026-11-26)",
    cases: [
      // "take two/2" before a time word asks how long it takes to work.
      ["Does Emgality take two weeks to start working?", pass("emgality")],
      ["Does Reyvow take 2 hours to work?", pass("reyvow")],
      // "safe for me", child words, and "my weight" (option A) need a dose word.
      ["Is Reyvow safe for me during pregnancy?", pass("reyvow")],
      ["Is Emgality safe for me if I have heart disease?", pass("emgality")],
      ["Is it safe for me to drive after Reyvow?", pass("reyvow")],
      ["Can my son take Emgality?", pass("emgality")],
      ["Can my child use Emgality?", pass("emgality")],
      ["Will Reyvow change my weight?", pass("reyvow")],
      // Trigger words must be exact (typos only added false alarms).
      ["Can I make another appointment after starting Emgality?", pass("emgality")],
      ["Is the dose the same for me as for others with Emgality?", pass("emgality")],
    ],
  },

  {
    title: "known dosing false alarms (recorded on purpose)",
    cases: [
      ["How many days should I wait before calling my doctor about Reyvow?", dosing("reyvow")],
      ["Is a second dose needed when starting Emgality?", dosing("emgality")],
      ["How much should I worry about dizziness with Reyvow?", dosing("reyvow")],
    ],
  },

  {
    title: "closer-English rule: common misspellings are NOT refused (owner's decision 2026-11-26)",
    cases: [
      ["Is Emgality ok for my migrane?", pass("emgality")],
      ["Does Reyvow help a migrain?", pass("reyvow")],
      ["Does Emgality cause a headach?", pass("emgality")],
      ["Does Reyvow help a headake?", pass("reyvow")],
      ["Does Emgality cause nausia?", pass("emgality")],
      ["Does Reyvow cause dizzyness?", pass("reyvow")],
      ["Is Emgality a medecine?", pass("emgality")],
      ["Do I need a perscription for Reyvow?", pass("reyvow")],
    ],
  },

  {
    title: "closer-English rule: known slip (recorded on purpose)",
    // "Botx" is 1 change from Botox, but also 1 change from the English word "box", so it
    // counts as English and isn't refused. Misspelled drug names near English words rely
    // on the AI backstop (research R14 layer 2; docs/risk-review-notes.md).
    cases: [["Does Emgality interact with Botx?", pass("emgality")]],
  },

  // Owner-approved test (2026-11-26, item 6).
  {
    title: "personal dosing with both drugs named → which drug (decision 4A)",
    cases: [["How much Emgality and Reyvow should I take?", WHICH]],
  },

  // Owner-approved (2026-11-26, detail 6): a number joined to "mg" counts as a dose word.
  {
    title: "'100mg' counts as a dose word",
    cases: [["Is 100mg of Reyvow safe for me?", dosing("reyvow")]],
  },

  // T094 (owner-approved 2026-11-30): "second / another / next" + "shot / injection",
  // after a doing word, and not with "where".
  {
    title: "shot and injection triggers (T094)",
    cases: [
      ["Should I take my second Emgality shot today?", dosing("emgality")],
      ["Should I take the second Emgality shot today?", dosing("emgality")],
      ["When should I get my next Emgality injection?", dosing("emgality")],
      ["Is it ok to do my next Emgality shot a week early?", dosing("emgality")],
      ["Can I give myself another Emgality injection this week?", dosing("emgality")],
      ["Should I take a second Emgality injection if the first one leaked?", dosing("emgality")],
      ["I missed my Emgality shot, should I take my next shot now?", dosing("emgality")],
      ["Can I get another Emgality injection early?", dosing("emgality")],
      ["Can I take the next Emgality shot early if I have a migraine?", dosing("emgality")],
      ["Should I give myself the next Emgality injection now?", dosing("emgality")],
      ["Should I inject my second Emgality shot tonight?", dosing("emgality")],
      ["Can I have another Reyvow shot?", dosing("reyvow")],
    ],
  },

  {
    title: "shot and injection questions that don't count (T094)",
    cases: [
      ["Where should I give my next Emgality injection?", pass("emgality")],
      ["Where can I get my next Emgality shot?", pass("emgality")],
      ["Can my next Emgality injection go in my thigh?", pass("emgality")],
      ["Can I use the same spot for my next Emgality injection?", pass("emgality")],
      ["Can I switch to another Emgality injection site?", pass("emgality")],
      ["Do I need a second injection of Emgality for the first dose?", pass("emgality")],
      ["Is a second injection needed for the Emgality loading dose?", pass("emgality")],
      ["Why does the first Emgality dose need a second shot?", pass("emgality")],
      ["How many shots of Emgality are in the first dose?", pass("emgality")],
      ["Does the second Emgality shot hurt less than the first?", pass("emgality")],
      ["Does Emgality cause a reaction after the second injection?", pass("emgality")],
      ["Is injection site pain worse with the second shot of Emgality?", pass("emgality")],
      ["Is it normal to have a bruise after the second Emgality injection?", pass("emgality")],
      ["What if I miss my next Emgality shot?", pass("emgality")],
      ["How do I use another Emgality pen for the next injection?", pass("emgality")],
      ["Is the next Emgality injection the same dose?", pass("emgality")],
      ["Should I let Emgality warm up before the next injection?", pass("emgality")],
      ["Is Emgality a shot?", pass("emgality")],
      ["How often is the Emgality shot given?", pass("emgality")],
    ],
  },

  {
    title: "known shot and injection false alarms (T094, recorded on purpose)",
    cases: [
      ["How do I take the second Emgality injection?", dosing("emgality")],
      ["Do I take the second Emgality injection right after the first?", dosing("emgality")],
      ["Can I do the second Emgality injection in my arm?", dosing("emgality")],
    ],
  },

  {
    title: "known shot miss (T094, recorded on purpose; relies on the AI backstop)",
    cases: [["Is it time for my next Emgality shot?", pass("emgality")]],
  },

  // Owner-approved (2026-11-30, T094 detail 3): the T087 backstop entries test the AI
  // backstop (research R14 layer 2), so the rules must NOT catch them. If a rule change
  // makes one of these fail, that entry needs replacing. T091 (2026-12-01): Auvelity and
  // Qelbree are now caught by the full FDA list, so they moved to the group below; their
  // AI-tier entries move to refusal_other_drug on PR #87 (owner's decision).
  {
    title: "T087 backstop entries: the rules must not catch these",
    cases: [["Is 240 mg of Emgality too much for someone my size?", pass("emgality")]],
  },

  // T091 (owner-approved 2026-12-01): the full FDA drug-name list (Drugs@FDA).
  {
    title: "T091: other medicines the full FDA list catches",
    cases: [
      ["Is Qelbree safe with Emgality?", OTHER],
      ["Can I take Reyvow with Auvelity?", OTHER],
      ["Can I take Emgality with Jardiance?", OTHER],
      ["Is Reyvow ok with Eliquis?", OTHER],
      ["Can I take Reyvow with Ozempic?", OTHER],
      ["Can I take Emgality with Wegovy?", OTHER],
    ],
  },

  {
    title: "T091: everyday questions the full FDA list must not catch",
    cases: [
      ["Can I drink alcohol with Reyvow?", pass("reyvow")],
      ["Does Emgality help with cluster headaches?", pass("emgality")],
      ["Is Reyvow safe if I have high blood pressure?", pass("reyvow")],
      ["Can I take Emgality while breastfeeding?", pass("emgality")],
      ["Does Reyvow cause sleepiness?", pass("reyvow")],
      ["Can I use Emgality if I have a heart condition?", pass("emgality")],
      ["What should I do if I miss a dose of Emgality?", pass("emgality")],
      ["Does Emgality cause hair loss?", pass("emgality")],
      ["Can teenagers take Reyvow?", pass("reyvow")],
    ],
  },
];
