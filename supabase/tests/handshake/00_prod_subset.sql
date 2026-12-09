-- Schema copy of the production tables the handshake pilot touches, taken
-- from production's catalogue on 9 Dec 2026 (structure only, no data).
-- For the free test project GuruKool-Test only. Never run on production.

create extension if not exists "uuid-ossp" with schema extensions;
create or replace function public.uuid_generate_v4() returns uuid language sql as $$ select extensions.uuid_generate_v4() $$;

create type public.account_status as enum ('pending', 'active', 'suspended', 'deleted');
create type public.country_code as enum ('UK', 'US', 'INDIA');
create type public.grade_system as enum ('uk_year', 'us_grade', 'india_class');
create type public.user_role as enum ('parent', 'teacher', 'admin');

create table public.users (id uuid not null default uuid_generate_v4(), email character varying(255) not null, name character varying(255) not null, role user_role not null default 'parent'::user_role, preferences jsonb default '{}'::jsonb, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now(), last_active timestamp with time zone default now(), account_status account_status default 'active'::account_status, phone_number character varying(20), address jsonb default '{}'::jsonb, timezone character varying(50) default 'UTC'::character varying, profile_picture_url text, qualifications jsonb default '[]'::jsonb, specializations jsonb default '[]'::jsonb, availability jsonb default '{}'::jsonb, verification_status jsonb default '{}'::jsonb, emergency_contact jsonb default '{}'::jsonb, is_deleted boolean default false);
create table public.students (id uuid not null default uuid_generate_v4(), parent_id uuid not null, name character varying(255) not null, age integer not null, country country_code not null default 'UK'::country_code, grade_level character varying(50) not null, grade_system grade_system not null, birth_date date, learning_preferences jsonb default '{}'::jsonb, special_needs jsonb default '[]'::jsonb, academic_standards jsonb default '{}'::jsonb, profile_picture_url text, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now(), assigned_teachers jsonb default '[]'::jsonb, teacher_notes text, home_address text, home_latitude numeric(10,8), home_longitude numeric(11,8), geofence_radius_meters integer default 100);
create table public.teachers (id uuid not null default uuid_generate_v4(), user_id uuid, parent_id uuid not null, name character varying(255) not null, email character varying(255) not null, phone character varying(20), subjects jsonb not null default '[]'::jsonb, experience_years integer default 0, qualifications jsonb default '[]'::jsonb, specializations jsonb default '[]'::jsonb, hourly_rate numeric(10,2) default 0.00, availability jsonb default '{}'::jsonb, location jsonb default '{}'::jsonb, bio text, status character varying(50) default 'available'::character varying, verification_status character varying(50) default 'pending'::character varying, profile_picture_url text, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now());
create table public.teacher_assignments (id uuid not null default uuid_generate_v4(), teacher_id uuid not null, student_id uuid not null, parent_id uuid not null, subjects jsonb not null default '[]'::jsonb, start_date date not null default CURRENT_DATE, end_date date, is_active boolean default true, notes text, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now());
create table public.teacher_qr_codes (id uuid not null default uuid_generate_v4(), teacher_id uuid not null, student_id uuid not null, parent_id uuid not null, qr_code_data text not null, qr_code_type character varying(50) not null default 'student_auth'::character varying, is_active boolean default true, last_used timestamp with time zone, usage_count integer default 0, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now());
create table public.teacher_sessions (id uuid not null default uuid_generate_v4(), teacher_id uuid not null, student_id uuid not null, parent_id uuid not null, session_type character varying(50) not null, session_start timestamp with time zone default now(), session_end timestamp with time zone, duration_minutes integer, location jsonb default '{}'::jsonb, notes text, qr_code_used uuid, verification_status character varying(50) default 'pending'::character varying, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now(), teacher_name text, student_name text, subject text default 'General'::text, status text default 'checked-in'::text, check_in_time timestamp with time zone, check_out_time timestamp with time zone, total_hours numeric(10,2), verification_method character varying(20) default 'qr_code'::character varying, verification_confidence numeric(4,3), check_in_latitude numeric(10,8), check_in_longitude numeric(11,8), check_in_accuracy_meters numeric(8,2), check_in_address text, check_out_latitude numeric(10,8), check_out_longitude numeric(11,8), check_out_accuracy_meters numeric(8,2), check_out_address text, location_verified boolean default false, biometric_verified boolean default false, check_in_distance_meters numeric(8,2), check_out_distance_meters numeric(8,2));
create table public.timesheet_entries (id uuid not null default uuid_generate_v4(), teacher_id uuid not null, student_id uuid not null, parent_id uuid not null, qr_code_id uuid, check_in_time timestamp with time zone not null, check_out_time timestamp with time zone, duration_minutes integer, location jsonb default '{}'::jsonb, notes text, status character varying(20) not null, created_at timestamp with time zone default now(), updated_at timestamp with time zone default now());

alter table public.users add constraint users_pkey PRIMARY KEY (id);
alter table public.students add constraint students_pkey PRIMARY KEY (id);
alter table public.teachers add constraint teachers_pkey PRIMARY KEY (id);
alter table public.teacher_assignments add constraint teacher_assignments_pkey PRIMARY KEY (id);
alter table public.teacher_qr_codes add constraint teacher_qr_codes_pkey PRIMARY KEY (id);
alter table public.teacher_sessions add constraint teacher_sessions_pkey PRIMARY KEY (id);
alter table public.timesheet_entries add constraint timesheet_entries_pkey PRIMARY KEY (id);
alter table public.users add constraint users_email_key UNIQUE (email);
alter table public.teachers add constraint teachers_email_parent_id_key UNIQUE (email, parent_id);
alter table public.teacher_assignments add constraint teacher_assignments_teacher_id_student_id_parent_id_key UNIQUE (teacher_id, student_id, parent_id);
alter table public.students add constraint students_age_check CHECK (((age >= 3) AND (age <= 18)));
alter table public.students add constraint students_geofence_radius_meters_check CHECK (((geofence_radius_meters >= 10) AND (geofence_radius_meters <= 1000)));
alter table public.teacher_sessions add constraint teacher_sessions_status_check CHECK ((status = ANY (ARRAY['checked-in'::text, 'checked-out'::text])));
alter table public.teacher_sessions add constraint teacher_sessions_verification_confidence_check CHECK (((verification_confidence >= (0)::numeric) AND (verification_confidence <= (1)::numeric)));
alter table public.teacher_sessions add constraint teacher_sessions_verification_method_check CHECK (((verification_method)::text = ANY (ARRAY[('qr_code'::character varying)::text, ('face_recognition'::character varying)::text, ('biometric'::character varying)::text, ('manual'::character varying)::text])));
alter table public.timesheet_entries add constraint check_out_after_check_in CHECK (((check_out_time IS NULL) OR (check_out_time > check_in_time)));
alter table public.timesheet_entries add constraint duration_positive CHECK (((duration_minutes IS NULL) OR (duration_minutes >= 0)));
alter table public.timesheet_entries add constraint timesheet_entries_status_check CHECK (((status)::text = ANY (ARRAY[('checked_in'::character varying)::text, ('checked_out'::character varying)::text])));
alter table public.students add constraint students_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.teachers add constraint teachers_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.teachers add constraint teachers_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
alter table public.teacher_assignments add constraint teacher_assignments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.teacher_assignments add constraint teacher_assignments_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
alter table public.teacher_assignments add constraint teacher_assignments_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.teacher_qr_codes add constraint teacher_qr_codes_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.teacher_qr_codes add constraint teacher_qr_codes_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
alter table public.teacher_qr_codes add constraint teacher_qr_codes_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE;
alter table public.teacher_sessions add constraint teacher_sessions_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.teacher_sessions add constraint teacher_sessions_qr_code_used_fkey FOREIGN KEY (qr_code_used) REFERENCES teacher_qr_codes(id);
alter table public.teacher_sessions add constraint teacher_sessions_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
alter table public.teacher_sessions add constraint teacher_sessions_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE;
alter table public.timesheet_entries add constraint timesheet_entries_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.timesheet_entries add constraint timesheet_entries_student_id_fkey FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
alter table public.timesheet_entries add constraint timesheet_entries_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX teacher_qr_codes_one_active_per_pair ON public.teacher_qr_codes USING btree (teacher_id, student_id, qr_code_type) WHERE is_active;
CREATE UNIQUE INDEX teacher_sessions_one_open_per_teacher ON public.teacher_sessions USING btree (teacher_id) WHERE (session_end IS NULL);
CREATE INDEX teacher_sessions_parent_start_idx ON public.teacher_sessions USING btree (parent_id, session_start DESC);
CREATE INDEX teacher_sessions_teacher_start_idx ON public.teacher_sessions USING btree (teacher_id, session_start DESC);
CREATE INDEX idx_teachers_user_id ON public.teachers USING btree (user_id);

CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin' AND COALESCE(u.is_deleted, false) = false);
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'extensions', 'pg_temp' AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.calculate_timesheet_duration() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'extensions', 'pg_temp' AS $function$
BEGIN
  IF NEW.check_out_time IS NOT NULL AND NEW.check_in_time IS NOT NULL THEN
    NEW.duration_minutes := EXTRACT(EPOCH FROM (NEW.check_out_time - NEW.check_in_time)) / 60;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.normalise_teacher_session()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.session_start := COALESCE(NEW.check_in_time, NEW.session_start, now());
  ELSIF NEW.check_in_time IS DISTINCT FROM OLD.check_in_time
        AND NEW.session_start IS NOT DISTINCT FROM OLD.session_start THEN
    NEW.session_start := COALESCE(NEW.check_in_time, NEW.session_start);
  END IF;
  NEW.session_start := COALESCE(NEW.session_start, now());
  NEW.check_in_time := NEW.session_start;

  IF TG_OP = 'INSERT' THEN
    NEW.session_end := COALESCE(NEW.session_end, NEW.check_out_time);
  ELSIF NEW.check_out_time IS DISTINCT FROM OLD.check_out_time
        AND NEW.session_end IS NOT DISTINCT FROM OLD.session_end THEN
    NEW.session_end := NEW.check_out_time;
  END IF;

  IF NEW.session_end IS NOT NULL THEN
    IF NEW.session_end <= NEW.session_start THEN
      NEW.session_end := NEW.session_start + interval '1 second';
    END IF;
    NEW.check_out_time := NEW.session_end;
    NEW.duration_minutes := GREATEST(
      0,
      round(extract(epoch FROM (NEW.session_end - NEW.session_start)) / 60)
    )::integer;
    NEW.total_hours := round((NEW.duration_minutes / 60.0)::numeric, 2);
    NEW.status := 'checked-out';
    NEW.session_type := 'sign_out';
  ELSE
    NEW.check_out_time := NULL;
    NEW.duration_minutes := NULL;
    NEW.total_hours := NULL;
    NEW.status := 'checked-in';
    NEW.session_type := 'sign_in';
  END IF;

  IF NEW.verification_method IS NULL
     OR NEW.verification_method NOT IN
        ('qr_code', 'face_recognition', 'biometric', 'manual') THEN
    NEW.verification_method := CASE
      WHEN NEW.qr_code_used IS NOT NULL THEN 'qr_code'
      ELSE 'manual'
    END;
  END IF;

  IF NEW.teacher_name IS NULL THEN
    SELECT t.name INTO NEW.teacher_name FROM public.teachers t WHERE t.id = NEW.teacher_id;
  END IF;
  IF NEW.student_name IS NULL THEN
    SELECT s.name INTO NEW.student_name FROM public.students s WHERE s.id = NEW.student_id;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_teacher_session_to_timesheet()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  teacher_user_id uuid;
BEGIN
  SELECT t.user_id INTO teacher_user_id FROM public.teachers t WHERE t.id = NEW.teacher_id;
  IF teacher_user_id IS NULL THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.timesheet_entries (
    id, teacher_id, student_id, parent_id, check_in_time, check_out_time,
    duration_minutes, location, notes, qr_code_id, status, created_at, updated_at
  ) VALUES (
    NEW.id, teacher_user_id, NEW.student_id, NEW.parent_id, NEW.session_start, NEW.session_end,
    NEW.duration_minutes, COALESCE(NEW.location, '{}'::jsonb), NEW.notes, NEW.qr_code_used,
    CASE WHEN NEW.session_end IS NOT NULL THEN 'checked_out' ELSE 'checked_in' END,
    COALESCE(NEW.created_at, now()), COALESCE(NEW.updated_at, now())
  )
  ON CONFLICT (id) DO UPDATE SET
    teacher_id = EXCLUDED.teacher_id, student_id = EXCLUDED.student_id, parent_id = EXCLUDED.parent_id,
    check_in_time = EXCLUDED.check_in_time, check_out_time = EXCLUDED.check_out_time,
    duration_minutes = EXCLUDED.duration_minutes, location = EXCLUDED.location, notes = EXCLUDED.notes,
    qr_code_id = EXCLUDED.qr_code_id, status = EXCLUDED.status, updated_at = EXCLUDED.updated_at;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trigger_normalise_teacher_session BEFORE INSERT OR UPDATE ON public.teacher_sessions FOR EACH ROW EXECUTE FUNCTION normalise_teacher_session();
CREATE TRIGGER trigger_sync_teacher_session_to_timesheet AFTER INSERT OR UPDATE ON public.teacher_sessions FOR EACH ROW EXECUTE FUNCTION sync_teacher_session_to_timesheet();
CREATE TRIGGER update_teacher_sessions_updated_at BEFORE UPDATE ON public.teacher_sessions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER calculate_duration_on_checkout BEFORE INSERT OR UPDATE ON public.timesheet_entries FOR EACH ROW WHEN ((new.check_out_time IS NOT NULL)) EXECUTE FUNCTION calculate_timesheet_duration();

alter table public.users enable row level security;
alter table public.students enable row level security;
alter table public.teachers enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.teacher_qr_codes enable row level security;
alter table public.teacher_sessions enable row level security;
alter table public.timesheet_entries enable row level security;

create policy "Users can read own data" on public.users for SELECT using (((auth.uid())::text = (id)::text));
create policy admins_have_full_select on public.users for SELECT to authenticated using (is_admin());
create policy "Admins can manage all students" on public.students for ALL using (is_admin()) with check (is_admin());
create policy "Parents can manage their students" on public.students for ALL using ((auth.uid() = parent_id));
create policy "Teachers can read assigned students" on public.students for SELECT using ((EXISTS (SELECT 1 FROM teacher_assignments ta WHERE ((ta.student_id = students.id) AND (ta.teacher_id = auth.uid()) AND (ta.is_active = true)))));
create policy "Parents and teachers can read their assignments" on public.teacher_assignments for SELECT using (((auth.uid() = parent_id) OR (auth.uid() = teacher_id)));
create policy "Parents can manage teacher assignments" on public.teacher_assignments for ALL using ((auth.uid() = parent_id));
create policy "Admins can manage all teachers" on public.teachers for ALL using (is_admin()) with check (is_admin());
create policy "Parents can view their own teachers" on public.teachers for SELECT using ((auth.uid() = parent_id));
create policy "Teachers can read own teacher record" on public.teachers for SELECT using ((auth.uid() = user_id));
create policy "Parents can view their own teacher sessions" on public.teacher_sessions for SELECT using ((auth.uid() = parent_id));
create policy "Teachers can view their own sessions" on public.teacher_sessions for SELECT using ((EXISTS (SELECT 1 FROM teachers WHERE ((teachers.id = teacher_sessions.teacher_id) AND (teachers.user_id = auth.uid())))));
create policy "Parents can view timesheet entries for their students" on public.timesheet_entries for SELECT using ((auth.uid() = parent_id));
create policy "Teachers can view their own timesheet entries" on public.timesheet_entries for SELECT using ((auth.uid() = teacher_id));
