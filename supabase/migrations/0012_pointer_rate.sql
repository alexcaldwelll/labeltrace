-- 0012_pointer_rate: the AI test run saves its label-pointer rate (T042; SC-004;
-- owner's decisions, 2026-11-30).
--
-- The run report (src/lib/ci/run-report.ts) works out the share of label answers that
-- came back as a label pointer. tests/ai/setup.ts saves it on the run's test_runs row
-- with this function, while the run is still `running`, before finish_test_run(). The
-- release check reads it (it fails when the rate is missing or above 5%).
--
-- Only ai_tests_writer may call it. It refuses a null rate, a rate below 0 or above 1,
-- and a run that isn't `running`. finish_test_run() (0004) doesn't change.

create function public.set_pointer_rate(p_run_id uuid, p_rate numeric)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_rate is null or p_rate < 0 or p_rate > 1 then
    raise exception 'set_pointer_rate: the rate must be a number from 0 to 1 (got %)',
      coalesce(p_rate::text, 'nothing')
      using errcode = '22023';  -- invalid_parameter_value
  end if;

  update public.test_runs
     set pointer_rate = p_rate
   where id = p_run_id
     and status = 'running';

  if not found then
    raise exception 'set_pointer_rate: no running test run with id %', p_run_id
      using errcode = 'P0002';  -- no_data_found
  end if;
end;
$$;

revoke execute on function public.set_pointer_rate(uuid, numeric) from public;
revoke execute on function public.set_pointer_rate(uuid, numeric) from anon, authenticated;
grant  execute on function public.set_pointer_rate(uuid, numeric) to ai_tests_writer;
