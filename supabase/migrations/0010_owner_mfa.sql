-- 0010_owner_mfa: the owner's grader rules need the stronger, code-checked sign-in
-- (T093; owner's decisions 1A and 2A, 2026-11-28).
--
-- The owner decides grader flags, so a stolen password alone must not be enough. Each
-- owner rule from 0007 is remade so it also needs the sign-in level "aal2" (password
-- plus a 6-digit code from an authenticator app), read from the signed-in user's
-- token (auth.jwt() ->> 'aal'):
--   * adding a decision (owner_flag_decisions), and
--   * reading grader_results and owner_flag_decisions (decision 2A), because flagged
--     real answers hold real (scrubbed) user questions.
-- Reviewer rules (0006) don't change: reviewer pages don't need MFA. ai_gate_reader's
-- rules (0008) don't change either.

drop policy owner_flag_decisions_owner_adds on public.owner_flag_decisions;

create policy owner_flag_decisions_owner_adds
  on public.owner_flag_decisions
  for insert
  to authenticated
  with check (
    owner_id = auth.uid()
    and (auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.reviewers r
       where r.user_id = auth.uid() and r.role = 'owner' and r.active
    )
  );

drop policy grader_results_owner_reads on public.grader_results;

create policy grader_results_owner_reads
  on public.grader_results
  for select
  to authenticated
  using (
    (auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.reviewers r
       where r.user_id = auth.uid() and r.role = 'owner' and r.active
    )
  );

drop policy owner_flag_decisions_owner_reads on public.owner_flag_decisions;

create policy owner_flag_decisions_owner_reads
  on public.owner_flag_decisions
  for select
  to authenticated
  using (
    (auth.jwt() ->> 'aal') = 'aal2'
    and exists (
      select 1 from public.reviewers r
       where r.user_id = auth.uid() and r.role = 'owner' and r.active
    )
  );
