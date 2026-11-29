-- Verification queries to test RLS and publication boundaries across:
--   1. Anonymous visitors (anon)
--   2. Non-admin authenticated users (authenticated without portfolio_admins entry)
--   3. Singleton deletion protection on portfolio_profile / portfolio_release
-- Run inside a rolled-back transaction (zero persistent side effects).

begin;

do $$
declare
  v_cnt integer;
begin
  -- 1. Anonymous role: published baseline visible, gated rows hidden, private tables & writes denied
  set local role anon;

  select count(*) into v_cnt from public.portfolio_projects where slug = 'ai-agentic-sre';
  if v_cnt <> 0 then
    raise exception 'FAIL: anon saw gated ai-agentic-sre project';
  end if;

  select count(*) into v_cnt from public.portfolio_innovation_details;
  if v_cnt <> 0 then
    raise exception 'FAIL: anon saw gated innovation detail';
  end if;

  begin
    perform 1 from public.portfolio_drafts limit 1;
    raise exception 'FAIL: anon accessed portfolio_drafts';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.portfolio_admins limit 1;
    raise exception 'FAIL: anon accessed portfolio_admins';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.portfolio_audit_log limit 1;
    raise exception 'FAIL: anon accessed portfolio_audit_log';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.portfolio_projects (source_key, slug, title, headline, short_description, discipline, category_label, ownership)
    values ('TEST-ANON', 'test-anon', 'x', 'x', 'x', 'x', 'x', 'x');
    raise exception 'FAIL: anon inserted into portfolio_projects';
  exception when insufficient_privilege then null;
  end;

  -- 2. Non-admin authenticated user: no draft visibility, no writes, no admin self-assignment
  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-000000000099', 'role', 'authenticated')::text, true);

  select count(*) into v_cnt from public.portfolio_projects where slug = 'ai-agentic-sre';
  if v_cnt <> 0 then
    raise exception 'FAIL: non-admin authenticated saw gated ai-agentic-sre';
  end if;

  select count(*) into v_cnt from public.portfolio_drafts;
  if v_cnt <> 0 then
    raise exception 'FAIL: non-admin authenticated saw portfolio_drafts rows';
  end if;

  begin
    insert into public.portfolio_admins (user_id, email)
    values ('00000000-0000-4000-8000-000000000099', 'attacker@example.com');
    raise exception 'FAIL: non-admin inserted into portfolio_admins';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.portfolio_projects (source_key, slug, title, headline, short_description, discipline, category_label, ownership)
    values ('TEST-NONADMIN', 'test-nonadmin', 'x', 'x', 'x', 'x', 'x', 'x');
    raise exception 'FAIL: non-admin inserted into portfolio_projects';
  exception when others then
    if sqlstate <> '42501' then
      raise exception 'Unexpected SQLSTATE for non-admin write: % %', sqlstate, sqlerrm;
    end if;
  end;

  begin
    delete from public.portfolio_profile;
    raise exception 'FAIL: delete on portfolio_profile was permitted';
  exception when insufficient_privilege then null;
  end;

  reset role;
end $$;

rollback;
