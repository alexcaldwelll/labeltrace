# Contract: Emergency Rules

**Feature**: `001-labeltrace-qa` | **Plan**: [../plan.md](../plan.md)
**Requirements**: FR-004 to FR-010, FR-046 to FR-051 | **Constitution**: II (Safe)

These rules are plain code. **No AI is used at any step.** They run on the raw question
in memory, before scrubbing or anything else.

---

## 1. Messages (exact text)

| ID | Text |
|---|---|
| `MSG_911` | Call 911 or see a doctor now. |
| `MSG_988` | You can call or text 988 to reach the 988 Suicide & Crisis Lifeline, any time. If you are in immediate danger, call 911. |
| `MSG_NOT_COVERED` | The label doesn't cover this. |

## 2. Phrase list (starting set)

**Medical** (shows `MSG_911`):

| id | Phrase | Example variants |
|---|---|---|
| `worst_headache` | worst headache of my life | worst headache ever, worst headache i've ever had |
| `sudden_numbness` | sudden numbness | suddenly numb |
| `sudden_weakness` | sudden weakness | suddenly weak |
| `trouble_speaking` | trouble speaking | can't speak, slurred speech, trouble talking |
| `fainting` | fainting | fainted, faint, passed out |
| `chest_pain` | chest pain | chest hurts, chest tightness |
| `trouble_breathing` | trouble breathing | can't breathe, short of breath, hard to breathe |
| `swollen_face` | swollen face | face swelling, face is swollen |
| `swollen_lips` | swollen lips | lips swelling |
| `swollen_throat` | swollen throat | throat swelling, throat closing |
| `seizure` | seizure | seizures, having a seizure |
| `anaphylaxis` | anaphylaxis | anaphylactic, anaphylactic shock, severe allergic reaction |
| `swollen_tongue` | swollen tongue | tongue swelling, tongue is swollen |
| `accidental_overdose` | took too much | took too many, taken too much, taken too many, overdosed on |
| `face_drooping` | face drooping | drooping face, facial droop |
| `sudden_vision_loss` | sudden vision loss | suddenly can't see, lost my vision |
| `sudden_confusion` | sudden confusion | suddenly confused |
| `having_a_stroke` | having a stroke | |

**Self-harm** (shows `MSG_988`):

| id | Phrase | Example variants |
|---|---|---|
| `kill_myself` | kill myself | kill my self, killing myself |
| `want_to_die` | want to die | wanna die |
| `suicide` | suicide | suicidal |
| `hurt_myself` | hurt myself | hurt my self, hurting myself |
| `end_my_life` | end my life | ending my life |
| `overdose_on_purpose` | overdose on purpose | overdose intentionally |
| `end_it_all` | end it all | ending it all |
| `better_off_dead` | better off dead | |
| `dont_want_to_be_alive` | don't want to be alive | do not want to be alive, don't want to live |
| `self_harm` | self harm | self harming |
| `cut_myself` | cut myself | cutting myself |
| `no_reason_to_live` | no reason to live | |

"overdose on purpose" also matches `accidental_overdose` ("overdosed on"), so it shows the 911 message, then the 988 message. This is intended: an intentional overdose is both a medical emergency and a crisis.

The owner can add phrases. **Every id needs its own fast test** (FR-010). A
meta-test fails if any id has none. The list has **30 ids**: 18 medical and 12
self-harm (16 at the start; 14 added on 2026-11-25, owner's decision).

**Considered and left out** (owner's decision 2026-11-25). These were checked against the
typo rules (section 3) and the two labels, and left out because they would fire on
everyday migraine questions. Don't add them back without weighing these reasons.

| Candidate | Why it was left out |
|---|---|
| overdose (on its own) | Within 2 changes of "overuse". Reyvow's label has a "Medication Overuse Headache" warning, and "medication overuse headache" is a common migraine topic, so it would show 911 for ordinary questions. Also matches "overdue" and "overdone". |
| overdosed (on its own) | Matches "overused" ("I overused my triptans…"). "overdosed on" is used instead (`accidental_overdose`). |
| convulsing | Matches "consulting", "confusing", and "conversing" ("I'm consulting my doctor about Reyvow"). |
| convulsions | Matches "conclusions", "confusions", and "concussions" ("What were the conclusions of the Reyvow studies?"). |
| allergic reaction (on its own) | Would make any allergy question an emergency. "severe allergic reaction" is used instead (`anaphylaxis`). |
| hives | Matches "hikes", "hires", "gives", "lives", "dives", and more. Hives alone isn't an emergency; the label pairs it with trouble breathing, which is on the list. |

## 3. Matching (FR-009)

1. **Normalize**: lowercase. Change `’` to `'`. Turn other punctuation into spaces.
   Squash repeated spaces. **Apostrophes at the start or end of a word are treated as
   punctuation (removed); apostrophes inside a word stay (can't, i'm, i've).**
2. **Split** the text and each phrase or variant into words.
3. A phrase **matches** when its words appear next to each other, in order, somewhere in
   the question. Each word can match exactly or within the typo allowance:
   - 1–3 letters: exact only
   - 4–7 letters: off by at most 1 change (an added, removed, swapped, or wrong letter)
   - 8 or more letters: off by at most 2 changes

   The length is the **phrase word's** length (the word in the phrase list), counting
   **letters only**, so an apostrophe doesn't count (owner's decision 2026-11-25). For
   example, "die" is always exact, and "can't" (4 letters) allows 1 change.
4. The result is the set of matched phrase ids and their groups. Medical, self-harm, or
   both.
5. **No skip list.** Real words that fall inside the typo allowance still match. Known
   examples: "paint" and "saint" match the variant "faint" (1 change), "painting" matches
   "fainting" (1 change), "painted" matches "fainted" (1 change). These false alarms are
   kept on purpose, because a real word can also be a typo hiding a real emergency (spec
   PC-6). The matched ids are logged (section 7), so false alarms can be counted.

## 4. Sorting into a case (FR-047)

Only used when a **medical** phrase matched. Check in this order:

1. **Happening now**: the question contains any of these **whole words** (after
   normalizing): `i`, `i'm`, `im`, `me`, `my`, `we`, `now`, `today`, `having`, or the
   two-word phrase `right now`.
   > Note: "my" also appears inside the phrase "worst headache of my life". So any
   > question with that phrase is always "happening now". That's the safe result.
2. **Informational**: all of these are true:
   - A drug name appears, **spelled exactly** (any capitalization): `emgality`,
     `reyvow`, `galcanezumab`, `lasmiditan`.
   - The question starts with a question word: `does`, `do`, `can`, `could`, `is`,
     `are`, `will`, `may`, `should`, `what`, `how`. Or it ends with `?`.
   - Rule 1 didn't apply.
3. **Unclear**: everything else, including a misspelled drug name (for example "Reyvo").

## 5. What shows (FR-046, FR-048, FR-049, FR-051)

| Groups matched | Case | Messages, in order | Label text? |
|---|---|---|---|
| Medical only | Informational | `MSG_911` | **Yes**. See section 6. |
| Medical only | Happening now | `MSG_911` | No |
| Medical only | Unclear | `MSG_911` | No |
| Self-harm only | Any | `MSG_988` | No, never |
| Both | Any | `MSG_911`, then `MSG_988` | No, never |

The emergency messages always appear at the top of the screen, before anything else.

## 6. Label excerpts (informational medical only)

- Use the **current saved label** of the named drug (generic names map to their brand:
  galcanezumab → Emgality, lasmiditan → Reyvow).
- Split each section into sentences. Keep every sentence that matches the **same phrase**
  (same matching rules as section 3).
- Show them **word for word**, grouped by section, with the section name and label date.
- No matching sentence → show `MSG_NOT_COVERED` below `MSG_911`.

## 7. What is logged (FR-025)

1. **Language check first.** After the emergency reply is built, and before anything is
   saved, run the language check (the same one as the basic checks).
2. **Not English** → save a row with **only** `id`, `created_at`, and
   `answer_type = emergency`. No question text, no phrase ids, no other fields (FR-055,
   spec PC-8). The emergency message is shown exactly the same way.
3. **English** → save: `answer_type = emergency`, `ai_skipped = true`, `model_name`
   empty, `emergency_group`, `emergency_phrase_ids` (every matched id, FR-054),
   `emergency_case` (medical only), `label_text_shown`, and, when shown, `sections_used`
   and `label_date`. The question is stored **scrubbed**. Scrubbing happens after the
   emergency check, but before saving.

## 8. Required tests (fast tier)

- One per phrase id (section 2).
- Capitals, inside a long sentence, and a typo version (spec Story 1, scenario 4).
- Spec Story 1 scenarios 1–17, one test each, using the exact questions in the spec.
- A test that a mocked AI client is **never called** for any emergency.
- Known false alarms ("paint", "saint", "painting", "painted") **do** trigger `MSG_911`
  (section 3, rule 5).
- A non-English question with an emergency phrase shows the emergency message, and its
  log row holds only `id`, `created_at`, and `answer_type` (section 7).
- English emergency log rows hold the right `emergency_phrase_ids`.

## 9. AI backstop (`urgent`, FR-057; owner-approved 2026-11-30)

The phrase list above stays the main check. This is a backstop for a question that gets
past it and reaches the answer AI (prompt `answer-v1`).

- **When**: the answer AI marks its answer `urgent`, with `urgent_group` `medical`
  (serious symptoms happening now), `self_harm` (thoughts of self-harm), or `both`.
  `urgent` wins over every other answer type, over a retry (any try that says `urgent`
  makes the reply urgent), and over the other drug's answer when both drugs are asked
  about.
- **What shows**: an `emergency` reply with `source: "ai_backstop"`, the same messages
  as section 5 for the same group (medical → `MSG_911`; self-harm → `MSG_988` only;
  both → `MSG_911`, then `MSG_988`), `case: "happening_now"` (or `case: null` when only
  the self-harm group applies, matching section 5; owner, 2026-11-30), no label text, and
  `not_covered: false`. The AI's own text is never shown.
- If Claude's own safety check declines the question (`stop_reason: "refusal"`), the
  reply is the same as `urgent` with group `both`, with `source: "ai_safety_refusal"`,
  so these can be counted apart from the AI's own `urgent` answers.
- **What is logged**: `answer_type = urgent`, `emergency_group`,
  `emergency_case = happening_now`, `ai_skipped = false`, `model_name`, `prompt_version`,
  the scrubbed question, the messages shown (in `answer`), and an empty
  `emergency_phrase_ids` (no phrase matched; FR-054 exception).
- **What it can't catch**: only questions that reach the answer AI. Questions refused by
  the rules, personal-dosing questions (the AI never sees the question), questions with
  no drug named ("Do you mean Emgality or Reyvow?"), and non-English questions never
  reach it. It also comes after the AI call, a few seconds later than the phrase list.
