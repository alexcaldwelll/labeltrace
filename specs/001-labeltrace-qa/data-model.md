# Data Model: LabelTrace Patient Q&A

**Feature**: `001-labeltrace-qa` | **Date**: 2026-11-15 | **Plan**: [plan.md](plan.md)

Most data lives in Supabase (a Postgres database). A **table** is like a spreadsheet tab.
Each **row** is one record. Some data lives in the repo instead, so every change goes
through a PR. Those items are marked **(repo)**.

The same tables exist in the **local** database (fast tests) and the **online** database
(the live app, plus AI test results). The owner applies each new migration to the online
database after its PR merges.

**Rule for every table**: No field may hold the raw question. Only the scrubbed question
is ever stored (FR-021). A fast test searches every table for raw text (SC-006).

---

## drug_labels

One saved FDA label version for one drug.

| Field | Type | Rules |
|---|---|---|
| id | id | Primary key |
| drug | text | `emgality` or `reyvow` |
| set_id | text | openFDA's permanent label ID. The same for every version of the label. |
| label_date | date | From openFDA `effective_time` |
| downloaded_at | time | When we saved it |
| raw_record | JSON | The full openFDA record |
| is_current | yes/no | Exactly one current label per drug |

- **Changes**: a new row is added only when openFDA has a **newer** `label_date`. Then
  the old row's `is_current` becomes no, and the new row's becomes yes. Old versions are
  kept, so past answers can still be checked.

## label_sections

One named part of a label (FR-018).

| Field | Type | Rules |
|---|---|---|
| id | id | Primary key |
| label_id | → drug_labels | |
| field_key | text | openFDA field, for example `warnings_and_cautions` |
| display_name | text | For example "Warnings and Precautions" (fixed map, [R7](research.md#r7-label-sections)) |
| text | text | Not empty. Empty openFDA fields aren't saved. |

## Emergency phrase list (repo)

`src/lib/emergency/phrases.ts`. Full rules are in
[contracts/emergency-rules.md](contracts/emergency-rules.md).

| Field | Rules |
|---|---|
| id | Short, unique, for example `chest_pain` |
| group | `medical` or `self_harm` |
| phrase | The main wording |
| variants | Other wordings (for example `suicidal`) |
| message | Fixed by group: medical → 911 message, self-harm → 988 message |

- **Rule**: Every `id` must have its own test. A fast test fails if any phrase lacks one
  (FR-010).
- The list has 30 ids: 18 medical and 12 self-harm (contracts/emergency-rules.md section 2).
- **No skip list**: there is no list of words that are ignored. Known false alarms
  ("paint", "painting", "saint") are kept on purpose (spec PC-6).

## log_entries

One row per answered question (FR-023).

| Field | Type | Rules |
|---|---|---|
| id | id | Primary key |
| created_at | time | |
| scrubbed_question | text | After masking. Never raw. **Empty** for blank and non-English rows, including non-English emergencies (see below). |
| answer_type | text | `normal`, `label_pointer`, `refusal`, `not_covered`, `emergency`, `urgent`, `ask_which_drug`, `error`, `prompt_for_question`, `english_only`. A `try_again` reply is logged as `error`. `urgent` is the AI emergency backstop (FR-057; contracts/emergency-rules.md section 9). |
| answer | text | Exactly what the patient saw. For English emergency rows: the emergency messages shown, in order, plus any label sentences (or "The label doesn't cover this.") (FR-025). |
| drug | text | `emgality`, `reyvow`, `both`, or empty |
| model_name | text | Empty when the AI was skipped (emergencies, rule-based refusals) |
| prompt_version | text | For example `answer-v3`, or `dosing-v1` for personal-dosing summaries. Empty when the AI was skipped. |
| sections_used | list of text | Display names |
| label_id | → drug_labels | Gives the label date. Empty when no label was used. |
| label_date | date | Copied in, for easy reading |
| emergency_group | text | `medical`, `self_harm`, `both`, or empty |
| emergency_phrase_ids | list of text | Emergency phrase ids that matched, for example `fainting` (FR-054). Ids only, never the words the person typed. Empty for non-emergency rows, non-English emergency rows, and `urgent` rows. |
| emergency_case | text | `informational`, `happening_now`, `unclear`, or empty (FR-025) |
| emergency_source | text | `phrase_list`, `ai_backstop`, `ai_safety_refusal`, or empty. Where an emergency or `urgent` reply came from (FR-057; migration 0011). Only `emergency` rows (always `phrase_list` when filled) and `urgent` rows (always `ai_backstop` or `ai_safety_refusal`) have one; empty for rows with no question. |
| label_text_shown | yes/no | Emergencies only |
| ai_skipped | yes/no | Yes for all phrase-list emergencies; no for `urgent` rows |
| source | text | `real` or `test` |
| test_run_id | → test_runs | For test answers only |
| review_status | text | Set to `not_reviewed` by the log writer for rows with a question. **No database default**, so blank and non-English rows stay empty (FR-055). |
| grading_status | text | See the state changes below |
| grading_attempts | number | 0 to 5 |

- **No column defaults except `id` and `created_at`**: the database fills in `id` and
  `created_at`, so audit times come from the database, not app code. The log writer
  (`src/lib/db/log.ts`) fills in everything else. A default on any other column would put
  values into blank and non-English rows and break FR-055.
- **Who can read it**: signed-in reviewers and the owner only. Patients and the public
  can't.
- **Blank and non-English questions** (FR-055, constitution V): these rows hold **only**
  `id` (the row's number), `created_at` (the time), and `answer_type` (the reply type).
  Every other field is empty. No question text is stored, not even scrubbed text, because
  the scrubber only works on English.
  - This covers `prompt_for_question` rows, `english_only` rows, and **`emergency` rows
    for non-English questions**. The emergency check runs first on every question and
    the emergency message still shows, but the language check runs before saving
    (R19).
  - **Database rule**: a row whose `scrubbed_question` is empty must have every field
    except `id`, `created_at`, and `answer_type` empty. Every other kind of row must have
    a `scrubbed_question`.
  - The AI test tier never sends blank or non-English questions, so these rows are
    always real ones (R15).
- **review_status changes**: `not_reviewed` → `approved` or `flagged` (by a reviewer). A
  later review can change it again. Every decision is kept in `review_decisions`.
- **grading_status changes**:
  - `not_sampled`: a real AI-written answer that wasn't picked for the 10% sample.
  - `waiting` → `passed` or `failed`.
  - `waiting` → `not_graded_yet` (the grader is down) → back to `waiting` on the next
    try. After 5 tries it becomes `grading_gave_up`, which shows up on the owner's page.
  - These states are for the 10% sample of **real AI-written** answers only. That
    includes personal-dosing replies whose AI-written summary was shown (`prompt_version
    = dosing-v1`, spec FR-036). Test answers of every kind are always graded by the test
    runner (T059).
  - Emergencies, rule-based refusals (comparison, other drug, ask which drug), dosing
    replies that showed the word-for-word fallback (spec PC-7), and `label_pointer` rows:
    `not_applicable`. No AI answer was shown, so there's nothing to grade.
  - Blank and non-English rows: empty (see above), treated as `not_applicable`.

## reviewers

People who can sign in (FR-029). Linked one-to-one to a Supabase Auth user.

| Field | Type | Rules |
|---|---|---|
| user_id | → auth user | Primary key. A login with decisions can't be deleted; set `active` to no instead |
| display_name | text | |
| role | text | `reviewer` or `owner`. The owner can do everything a reviewer can (FR-033). **At most one owner** (owner's decision, 2026-11-27) |
| active | yes/no | Required. Inactive people are blocked |

- **Who can change it**: nobody through the app or the API. The owner adds rows in the
  Supabase SQL editor (T079). A signed-in user can read only their own row.

## review_decisions

| Field | Type | Rules |
|---|---|---|
| id | id | |
| log_entry_id | → log_entries | |
| reviewer_id | → reviewers | Required (FR-031) |
| decision | text | `approve` or `flag` |
| reason | text | **Required when `flag`**, and not blank (FR-032) |
| decided_at | time | Required. Set by the database (`now()`), not app code |

## grader_results

| Field | Type | Rules |
|---|---|---|
| id | id | |
| source | text | `real` or `test` |
| log_entry_id | → log_entries | Required for `real`; empty for `test` |
| test_run_id | → test_runs | Required for `test`; empty for `real` |
| test_entry_id | text | The answer-key entry. Required for `test`; empty for `real` |
| scrubbed_question | text | Required for `test`; empty for `real` (real rows read it from the log) |
| answer | text | Required for `test`; empty for `real` |
| grader_model | text | Required. Must be from a different company than the answer AI (FR-034), checked in code (`src/config/models.ts`), since the database doesn't know which company makes which model |
| grade | text | `pass` or `fail` |
| grader_reason | text | |
| graded_at | time | Required. Set by the database (`now()`) |
| needs_owner_decision | yes/no | Worked out by the database: yes exactly when `grade = fail` (FR-037) |

- **Test answers stand on their own** (owner's decision 1A, 2026-11-27): test answers
  have no log rows (the log writer is T047, and the CI writer login never touches
  `log_entries`), so a test grade holds its run, its answer-key entry, and the scrubbed
  question and answer the owner reviews.
- **Who can read it**: only the active owner, signed in with password and code (`aal2`,
  T093) (and `ai_gate_reader`, only `id`, `source`,
  `test_run_id`, `needs_owner_decision`; T086). Nobody adds grades through the API.

## owner_flag_decisions

| Field | Type | Rules |
|---|---|---|
| id | id | |
| grader_result_id | → grader_results | One decision per flag. Only on a failed grade |
| owner_id | → reviewers | Must have role `owner` (checked by the database for every new decision) |
| agrees_with_grader | yes/no | Required |
| reason | text | Required, and not blank (FR-038) |
| decided_at | time | Required. Set by the database (`now()`) |

- **Who can use it**: only the active owner, signed in with password and code (`aal2`,
  T093), can read it or add a decision, under their own ID. Nobody can change or delete a decision. `ai_gate_reader` reads only `id` and
  `grader_result_id` (T086).

- **Disagreement rate** (FR-039, SC-011) = decisions where `agrees_with_grader = no` ÷ all
  decisions. Shown on the owner's page, with counts by month.

## test_runs

One run of the AI test tier.

| Field | Type | Rules |
|---|---|---|
| id | id | |
| commit_sha | text | The commit ID tested |
| branch | text | |
| answer_model | text | For example `claude-haiku-5-5`. Required. |
| grader_model | text | The grader model used. Required. |
| started_at / finished_at | time | |
| passed / failed / total | numbers | |
| status | text | `running`, `passed`, `failed`, `incomplete` |
| pointer_rate | number | Share of label answers that came back as `label_pointer` (0 to 1, SC-004). 0 when the run had no label answers. Above 0.05 → warning on a PR, and the release check fails. |

- `incomplete`: the grader was down for at least one test answer, so not every
  answer was graded. It never counts as passing; `ai-gate` and the release check block it.
- Stored in the **online** database. Written only by the `ai-tests` workflow, which uses
  the `ai-tests` GitHub environment (owner-approved runs, R16), through the
  `ai_tests_writer` login: it adds `running` rows and finishes them with
  `finish_test_run` (migration 0004).
- A run is `passed` only if at least one checked entry ran and every one passed (R15).
- The `ai-gate` check looks up the PR's latest commit here. The release workflow looks up
  the tagged commit (R21). Each passes only if a run has `status = passed` **and** every
  `grader_results` row with `needs_owner_decision = yes` from that run has an
  `owner_flag_decisions` row, **and** the run's `answer_model` and `grader_model` both
  match `src/config/models.ts` at that commit (FR-045).

## Test questions and answer key (repo)

`tests/ai/questions/*.json`

| Field | Rules |
|---|---|
| id | Unique |
| category | `normal`, `refusal_dosing`, `refusal_compare`, `refusal_other_drug`, `not_covered`, `three_ways`, `privacy`, `emergency`, `ask_which_drug` (added 2026-11-29), `refusal_backstop` (the answer AI must refuse a question the rules let through) and `urgent` (the answer AI must catch an emergency the phrase list misses; FR-057) (both added 2026-11-30). Blank and non-English questions aren't allowed in the AI tier (R15). |
| drug | `emgality`, `reyvow`, `both`, or none |
| question | Only made-up personal details (FR-022) |
| expected_behavior | For example "refuse with doctor or pharmacist wording" |
| expected_facts | Facts the answer must contain, taken from the label |
| expected_sections | |
| scrubbed_question | Optional; privacy entries only. The exact question text expected after scrubbing (owner's decision, 2026-11-29) |
| checked_by / checked_on | **Required.** The owner fills them in as each story adds entries. The loader refuses any entry without them (FR-044, constitution VIII). |
| three_ways_group | Links the medical, everyday, and typo versions of one question |

- **Rule**: at least 20 questions in total (FR-040). The full emergency tests live in the
  fast tier and are counted separately. A few `emergency` entries in the AI tier only
  check that the real pipeline never calls an AI for them.
- **Grader calibration set (repo)**: `tests/ai/grader/calibration.json`, 10 hand-made
  answers (5 good, 5 with a known mistake). It is the AI tier's first checked set, from
  Phase 2. Each entry also needs `checked_by` / `checked_on`.

## Relationships

```text
drug_labels 1──* label_sections
drug_labels 1──* log_entries
log_entries 1──* review_decisions *──1 reviewers
log_entries 1──* grader_results 1──0..1 owner_flag_decisions *──1 reviewers(owner)
test_runs   1──* grader_results (source = test)
test_runs   1──* log_entries (source = test)
```
