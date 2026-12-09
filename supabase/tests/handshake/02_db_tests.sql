-- Handshake DB tests – GuruKool-Test only. Runs in one transaction and rolls back.
-- Each row of the final result is one test: name, pass, detail.
begin;
create temp table r (n int, name text, pass boolean, detail text);
grant all on r to authenticated, anon;

-- Fixtures: one handshake visit for family A (tutor A, child A1)
insert into public.teacher_sessions (id, teacher_id, student_id, parent_id, session_type, verification_method)
values ('66666666-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','sign_in','handshake');
insert into public.handshake_codes (id, parent_id, code_hash, token_hash, expires_at)
values ('77777777-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','h1','t1', now()+interval '45 seconds'),
       ('77777777-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000001','h2','t2', now()+interval '45 seconds');
insert into public.handshake_visits (session_id, parent_id, teacher_id, student_id, mode, start_code_id, started_at, mid_check_due_at)
values ('66666666-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000001','in_person','77777777-0000-0000-0000-000000000001', now(), now()+interval '20 minutes');
insert into public.handshake_standin_links (parent_id, standin_name, token_hash, expires_at)
values ('11111111-0000-0000-0000-000000000001','Grandma','s1', now()+interval '12 hours');

insert into r select 1, 'handshake method kept (not relabelled manual)', verification_method='handshake', verification_method
  from public.teacher_sessions where id='66666666-0000-0000-0000-000000000001';
insert into r select 2, 'open session copied to timesheet_entries', count(*)=1 and min(status)='checked_in', count(*)||' row(s)'
  from public.timesheet_entries where id='66666666-0000-0000-0000-000000000001';

update public.teacher_sessions set session_end = session_start + interval '61 minutes' where id='66666666-0000-0000-0000-000000000001';
insert into r select 3, 'closing keeps method, timesheet checked_out with 61 min', s.verification_method='handshake' and t.status='checked_out' and t.duration_minutes=61,
  s.verification_method||' / '||t.status||' / '||t.duration_minutes
  from public.teacher_sessions s join public.timesheet_entries t on t.id=s.id where s.id='66666666-0000-0000-0000-000000000001';

-- Existing methods unchanged
insert into public.teacher_sessions (id, teacher_id, student_id, parent_id, session_type, verification_method)
values ('66666666-0000-0000-0000-000000000002','55555555-0000-0000-0000-000000000002','44444444-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000002','sign_in','face_recognition');
insert into r select 4, 'face_recognition still accepted', verification_method='face_recognition', verification_method from public.teacher_sessions where id='66666666-0000-0000-0000-000000000002';
update public.teacher_sessions set session_end=now()+interval '1 hour' where id='66666666-0000-0000-0000-000000000002';
insert into public.teacher_sessions (id, teacher_id, student_id, parent_id, session_type, verification_method)
values ('66666666-0000-0000-0000-000000000003','55555555-0000-0000-0000-000000000002','44444444-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000002','sign_in','something_else');
insert into r select 5, 'unknown method still relabelled manual (old behaviour kept)', verification_method='manual', verification_method from public.teacher_sessions where id='66666666-0000-0000-0000-000000000003';

-- Constraints
do $$ begin
  begin
    insert into public.handshake_visits (session_id, parent_id, teacher_id, student_id, mode, start_code_id, started_at, mid_check_due_at)
    values ('66666666-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000002','55555555-0000-0000-0000-000000000002','44444444-0000-0000-0000-000000000003','online','77777777-0000-0000-0000-000000000001', now(), now());
    insert into r values (6,'one start code cannot open two visits',false,'second insert accepted');
  exception when unique_violation then insert into r values (6,'one start code cannot open two visits',true,'unique_violation');
  end;
  begin
    update public.handshake_visits set mid_check_status='skipped';
    insert into r values (7,'mid_check_status limited to 4 values',false,'accepted');
  exception when check_violation then insert into r values (7,'mid_check_status limited to 4 values',true,'check_violation');
  end;
  begin
    insert into public.handshake_idempotency (user_id, key) values ('22222222-0000-0000-0000-000000000001','key-0001');
    insert into public.handshake_idempotency (user_id, key) values ('22222222-0000-0000-0000-000000000001','key-0001');
    insert into r values (8,'idempotency key claimed once per user',false,'accepted');
  exception when unique_violation then insert into r values (8,'idempotency key claimed once per user',true,'unique_violation');
  end;
end $$;

-- RLS as signed-in users
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-0000-0000-0000-000000000001","role":"authenticated"}',true);
insert into r select 9,'parent A sees own visit', count(*)=1, count(*)::text from public.handshake_visits;
insert into r select 10,'parent A sees own stand-in link', count(*)=1, count(*)::text from public.handshake_standin_links;
select set_config('request.jwt.claims','{"sub":"11111111-0000-0000-0000-000000000002","role":"authenticated"}',true);
insert into r select 11,'parent B cannot see family A visit', count(*)=0, count(*)::text from public.handshake_visits;
insert into r select 12,'parent B cannot see family A stand-in link', count(*)=0, count(*)::text from public.handshake_standin_links;
select set_config('request.jwt.claims','{"sub":"22222222-0000-0000-0000-000000000001","role":"authenticated"}',true);
insert into r select 13,'tutor A sees the visit they did', count(*)=1, count(*)::text from public.handshake_visits;
select set_config('request.jwt.claims','{"sub":"22222222-0000-0000-0000-000000000002","role":"authenticated"}',true);
insert into r select 14,'tutor B cannot see tutor A visit', count(*)=0, count(*)::text from public.handshake_visits;
do $$ begin
  begin perform 1 from public.handshake_codes limit 1; insert into r values (15,'signed-in user cannot read codes',false,'read allowed');
  exception when insufficient_privilege then insert into r values (15,'signed-in user cannot read codes',true,'permission denied'); end;
  begin perform 1 from public.handshake_idempotency limit 1; insert into r values (16,'signed-in user cannot read idempotency',false,'read allowed');
  exception when insufficient_privilege then insert into r values (16,'signed-in user cannot read idempotency',true,'permission denied'); end;
  begin update public.handshake_visits set client_response='agree'; insert into r values (17,'signed-in user cannot write visits',false,'update allowed');
  exception when insufficient_privilege then insert into r values (17,'signed-in user cannot write visits',true,'permission denied'); end;
  begin insert into public.handshake_attempts (teacher_user_id, ok) values ('22222222-0000-0000-0000-000000000002', true); insert into r values (18,'signed-in user cannot write attempts',false,'insert allowed');
  exception when insufficient_privilege then insert into r values (18,'signed-in user cannot write attempts',true,'permission denied'); end;
end $$;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  begin perform 1 from public.handshake_visits limit 1; insert into r values (19,'anonymous cannot read visits',false,'read allowed');
  exception when insufficient_privilege then insert into r values (19,'anonymous cannot read visits',true,'permission denied'); end;
  begin perform 1 from public.handshake_standin_links limit 1; insert into r values (20,'anonymous cannot read stand-in links',false,'read allowed');
  exception when insufficient_privilege then insert into r values (20,'anonymous cannot read stand-in links',true,'permission denied'); end;
end $$;
reset role;
select * from r order by n;
