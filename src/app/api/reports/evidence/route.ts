import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/auth-middleware';
import { termOfMonth } from '@/lib/terms';
import {
  SCOPES,
  redactReport,
  sharedParts,
  type Scope,
} from '@/lib/provider/scopes';
import {
  liveChildLinks,
  logAccess,
  providerAccessFor,
  resolveMembership,
} from '@/lib/provider/access';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  buildEvidenceReport,
  evidenceCsv,
  isMonth,
  monthRange,
  type NotesInput,
  type VisitInput,
  endedByFromNotes,
} from '@/lib/evidence/report';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' };

/** "2026-12" -> "2027-01-01" */
function nextMonthStart(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12
    ? `${y + 1}-01-01`
    : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/**
 * GET /api/reports/evidence
 *
 * Without studentId: the signed-in parent's children, for the picker.
 * With studentId and month (yyyy-mm): that child's evidence report for the
 * month, as JSON, or as CSV with format=csv. plannedHours (hours per week)
 * is optional and is not stored.
 *
 * A parent sees only their own children; an admin may pass parentId.
 * Provider staff (migration 029) pass providerId for the picker and see a
 * child only while its parent has agreed to share with their provider.
 */
export const GET = requireAuth(
  async (request: NextRequest, { user, authUser }) => {
    const params = new URL(request.url).searchParams;
    const db = getSupabaseAdmin() as unknown as SupabaseClient;

    const parentId =
      user.role === 'admin' && params.get('parentId')
        ? (params.get('parentId') as string)
        : user.id;

    const studentId = params.get('studentId');
    const providerParam = params.get('providerId');

    if (!studentId && providerParam) {
      const { membership } = await resolveMembership(
        db,
        authUser,
        providerParam
      );
      if (!membership) {
        return NextResponse.json(
          { error: 'Provider not found.' },
          { status: 404, headers: noStore }
        );
      }
      const links = await liveChildLinks(db, [membership.providerId]);
      const ids = links.map(l => l.student_id);
      const { data } = ids.length
        ? await db
            .from('students')
            .select('id, name')
            .in('id', ids)
            .order('name')
        : { data: [] };
      return NextResponse.json({ children: data ?? [] }, { headers: noStore });
    }

    if (!studentId && user.role !== 'parent' && user.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden' },
        { status: 403, headers: noStore }
      );
    }

    if (!studentId) {
      const { data, error } = await db
        .from('students')
        .select('id, name')
        .eq('parent_id', parentId)
        .order('name');
      if (error) {
        return NextResponse.json(
          { error: 'Could not load your children.' },
          { status: 500, headers: noStore }
        );
      }
      return NextResponse.json({ children: data ?? [] }, { headers: noStore });
    }

    const month = params.get('month');
    if (!isMonth(month)) {
      return NextResponse.json(
        { error: 'Choose a month in the form yyyy-mm.' },
        { status: 400, headers: noStore }
      );
    }

    const plannedRaw = params.get('plannedHours');
    const plannedHours = plannedRaw ? Number(plannedRaw) : null;
    if (
      plannedRaw &&
      !(
        Number.isFinite(plannedHours) &&
        (plannedHours as number) > 0 &&
        (plannedHours as number) <= 60
      )
    ) {
      return NextResponse.json(
        { error: 'Planned hours must be a number of hours a week, up to 60.' },
        { status: 400, headers: noStore }
      );
    }

    // The child must belong to this parent.
    const { data: child } = await db
      .from('students')
      .select('id, name, parent_id')
      .eq('id', studentId)
      .maybeSingle();
    const ownsChild =
      !!child &&
      (user.role === 'parent' || user.role === 'admin') &&
      (child as { parent_id: string }).parent_id === parentId;
    const viaProvider =
      child && !ownsChild
        ? await providerAccessFor(db, authUser, studentId)
        : null;
    if (!child || (!ownsChild && !viaProvider)) {
      return NextResponse.json(
        { error: 'Child not found.' },
        { status: 404, headers: noStore }
      );
    }

    const { from, to } = monthRange(month);

    const { data: sessionRows, error: sessionError } = await db
      .from('teacher_sessions')
      // '*' so the report still works before migration 028 adds visit_note.
      .select('*')
      .eq('student_id', studentId)
      .gte('session_start', from.toISOString())
      .lt('session_start', to.toISOString())
      .order('session_start', { ascending: true })
      .limit(1000);
    if (sessionError) {
      return NextResponse.json(
        { error: 'Could not load the visits.' },
        { status: 500, headers: noStore }
      );
    }
    const sessions = (sessionRows ?? []) as Array<{
      id: string;
      teacher_id: string | null;
      session_start: string;
      session_end: string | null;
      duration_minutes: number | null;
      verification_method: string | null;
      visit_note?: string | null;
      visit_note_updated_at?: string | null;
      notes?: string | null;
    }>;

    const teacherIds = [
      ...new Set(sessions.map(s => s.teacher_id).filter(Boolean)),
    ] as string[];
    const sessionIds = sessions.map(s => s.id);

    const [teachersRes, visitsRes, sheetsRes] = await Promise.all([
      teacherIds.length
        ? db.from('teachers').select('id, name').in('id', teacherIds)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
      sessionIds.length
        ? db
            .from('handshake_visits')
            .select(
              'session_id, client_response, client_question, mid_check_status'
            )
            .in('session_id', sessionIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      db
        .from('data_sheets')
        .select('date, title, activities, notes')
        .eq('student_id', studentId)
        .gte('date', `${month}-01`)
        .lt('date', nextMonthStart(month)),
    ]);

    const tutorName = new Map(
      ((teachersRes.data ?? []) as Array<{ id: string; name: string }>).map(
        t => [t.id, t.name]
      )
    );
    const handshake = new Map(
      ((visitsRes.data ?? []) as Array<Record<string, unknown>>).map(v => [
        String(v.session_id),
        v,
      ])
    );

    const visits: VisitInput[] = sessions.map(s => {
      const h = handshake.get(s.id);
      return {
        id: s.id,
        tutor: (s.teacher_id && tutorName.get(s.teacher_id)) || 'Tutor',
        startedAt: s.session_start,
        endedAt: s.session_end,
        minutes: s.duration_minutes,
        method: s.verification_method ?? '',
        parentResponse:
          (h?.client_response as VisitInput['parentResponse']) ?? null,
        parentQuestion: (h?.client_question as string | null) ?? null,
        midCheck: (h?.mid_check_status as VisitInput['midCheck']) ?? null,
        visitNote: s.visit_note ?? null,
        visitNoteUpdatedAt: s.visit_note_updated_at ?? null,
        endTimeEnteredBy: endedByFromNotes(s.notes),
      };
    });

    const notes: NotesInput[] = (
      (sheetsRes.data ?? []) as Array<{
        date: string;
        title: string | null;
        activities: unknown;
        notes: string | null;
      }>
    ).map(s => ({
      date: String(s.date).slice(0, 10),
      title: s.title,
      notes: s.notes,
      activities: Array.isArray(s.activities)
        ? (s.activities as Array<Record<string, unknown>>)
            .filter(a => a && a.completed !== false)
            .map(a => String(a.activityName ?? a.name ?? ''))
            .filter(Boolean)
        : [],
    }));

    const fullReport = buildEvidenceReport({
      child: {
        id: (child as { id: string }).id,
        name: (child as { name: string }).name,
      },
      month,
      visits,
      notes,
      plannedHoursPerWeek: plannedHours,
    });

    // Provider and council staff get only what the parent chose to share
    // (migration 031). The parent and admins see everything.
    const scopes: Scope[] = viaProvider ? viaProvider.scopes : [...SCOPES];
    const shared = sharedParts(scopes);
    const report = viaProvider ? redactReport(fullReport, scopes) : fullReport;

    // The parent's own account of this term (migration 030), if written.
    const term = termOfMonth(month);
    const { data: updateRow, error: updateError } = await db
      .from('parent_education_updates')
      .select('body, updated_at')
      .eq('student_id', studentId)
      .eq('term', term)
      .maybeSingle();
    const parentUpdate =
      shared.parentUpdate && !updateError && updateRow
        ? {
            term,
            body: (updateRow as { body: string }).body,
            updatedAt: (updateRow as { updated_at: string }).updated_at,
          }
        : null;

    const isCsv = params.get('format') === 'csv';
    if (isCsv && !shared.download) {
      return NextResponse.json(
        { error: 'The family has not shared a download of these records.' },
        { status: 403, headers: noStore }
      );
    }
    if (viaProvider) {
      await logAccess(db, {
        providerId: viaProvider.providerId,
        studentId,
        viewer: authUser,
        action: isCsv ? 'csv' : 'report',
        month,
      });
    }

    if (isCsv) {
      const safeName = report.child.name.replace(/[^A-Za-z0-9 _-]/g, '').trim();
      return new NextResponse(evidenceCsv(report), {
        headers: {
          ...noStore,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="Visits ${safeName} ${month}.csv"`,
        },
      });
    }

    return NextResponse.json(
      {
        report,
        term,
        parentUpdate,
        // What this viewer may do: only the child's parent writes the update.
        canWriteUpdate: ownsChild && user.role === 'parent',
        shared,
        viewer: viaProvider
          ? { kind: viaProvider.kind, name: viaProvider.providerName }
          : null,
      },
      { headers: noStore }
    );
  }
);
