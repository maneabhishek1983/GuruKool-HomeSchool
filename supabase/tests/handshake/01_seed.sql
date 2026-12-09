-- Synthetic test data for GuruKool-Test only. Invented people.
insert into public.users (id, email, name, role) values
 ('11111111-0000-0000-0000-000000000001','parent.a@test.invalid','Parent A','parent'),
 ('11111111-0000-0000-0000-000000000002','parent.b@test.invalid','Parent B','parent'),
 ('22222222-0000-0000-0000-000000000001','tutor.a@test.invalid','Tutor A','teacher'),
 ('22222222-0000-0000-0000-000000000002','tutor.b@test.invalid','Tutor B','teacher'),
 ('33333333-0000-0000-0000-000000000001','admin@test.invalid','Admin','admin');
insert into public.students (id, parent_id, name, age, grade_level, grade_system) values
 ('44444444-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','Child A1',9,'Year 4','uk_year'),
 ('44444444-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000001','Child A2',7,'Year 2','uk_year'),
 ('44444444-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000002','Child B1',10,'Year 5','uk_year');
insert into public.teachers (id, user_id, parent_id, name, email) values
 ('55555555-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','Tutor A','tutor.a@test.invalid'),
 ('55555555-0000-0000-0000-000000000002','22222222-0000-0000-0000-000000000002','11111111-0000-0000-0000-000000000002','Tutor B','tutor.b@test.invalid');
insert into public.teacher_assignments (teacher_id, student_id, parent_id) values
 ('22222222-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001'),
 ('22222222-0000-0000-0000-000000000002','44444444-0000-0000-0000-000000000003','11111111-0000-0000-0000-000000000002');
