-- 0011_urgent_answers: log rows for the AI emergency backstop (T040; FR-057;
-- contracts/emergency-rules.md section 9; owner-approved 2026-11-30).
--
-- 1. answer_type may be 'urgent': the answer AI marked the question urgent, or Claude's
--    own safety check declined it (T039), and the app showed the emergency messages.
-- 2. A new column, emergency_source, says where an emergency reply came from, so AI
--    backstop and safety-refusal replies can be counted apart from the phrase list.
-- 3. Only emergency and urgent rows have a source, and urgent rows always have an AI one
--    ("is not null" is needed: a check treats "null in (...)" as passing).
-- 4. FR-055 still holds: a row with no question holds nothing else, including the new
--    column.
-- Reviewers already read the whole table (0006), so they see the new column. Existing
-- rows fit every new rule: none is 'urgent' or has a source yet.

-- 1.
alter table public.log_entries drop constraint log_entries_answer_type_check;
alter table public.log_entries add constraint log_entries_answer_type_check
  check (answer_type in (
    'normal', 'label_pointer', 'refusal', 'not_covered', 'emergency', 'urgent',
    'ask_which_drug', 'error', 'prompt_for_question', 'english_only'));

-- 2.
alter table public.log_entries add column emergency_source text
  check (emergency_source in ('phrase_list', 'ai_backstop', 'ai_safety_refusal'));

-- 3.
alter table public.log_entries add constraint log_entries_emergency_source_rule check (
  (emergency_source is null or answer_type in ('emergency', 'urgent'))
  and (answer_type <> 'urgent'
       or (emergency_source is not null
           and emergency_source in ('ai_backstop', 'ai_safety_refusal')))
  and (answer_type <> 'emergency' or emergency_source is null
       or emergency_source = 'phrase_list')
);

-- 4. The same rule as 0002, with the new column added.
alter table public.log_entries drop constraint log_entries_question_rule;
alter table public.log_entries add constraint log_entries_question_rule check (
  (
    scrubbed_question    is null
    and answer               is null
    and drug                 is null
    and model_name           is null
    and prompt_version       is null
    and sections_used        is null
    and label_id             is null
    and label_date           is null
    and emergency_group      is null
    and emergency_phrase_ids is null
    and emergency_case       is null
    and emergency_source     is null
    and label_text_shown     is null
    and ai_skipped           is null
    and source               is null
    and test_run_id          is null
    and review_status        is null
    and grading_status       is null
    and grading_attempts     is null
  )
  or (
    scrubbed_question is not null
    and review_status is not null
  )
);
