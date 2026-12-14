import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { isTerm, termMonths, termOfDate } from '@/lib/terms';
import { monthRange } from '@/lib/evidence/report';
import { loadVisitsAndNotes } from '@/lib/evidence/load';
import { buildTermSummary, redactTermSummary } from '@/lib/evidence/term';
import { SCOPES, sharedParts, type Scope } from '@/lib/provider/scopes';
import { logAccess, providerAccessFor } from '@/lib/provider/access';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f-]{36}$/i;

function monthAfter(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12
    ? `${y + 1}-01-01`
    : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/**
 * GET /api/reports/term?studentId=&term=Autumn%202026
 *
 * One child's term on one page: hours by month and by tutor, subjects in
 * the lesson notes, weeks with a visit, and the parent's term update.
 * Same access as the monthly report: the child's parent, an admin, or
 * provider/council staff the parent shares with, who get only what the
 * parent chose to share. Staff opening it is logged for the parent.
 */
export const GET = requireAuth(
  async (request: NextRequest, { user, authUser }) => {
    const params = new URL(request.url).searchParams;
    const studentId = params.get('studentId') ?? '';
    const term = params.get('term') || termOfDate();
    if (!UUID.test(studentId)) {
      return NextResponse.json(
        { error: 'Choose a child.' },
        { status: 400, headers: noStore }
      );
    }
    if (!isTerm(term)) {
      return NextResponse.json(
        { error: 'Choose a term, for example "Autumn 2026".' },
        { status: 400, headers: noStore }
      );
    }

    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { data: child } = await db
      .from('students')
      .select('id, name, parent_id')
      .eq('id', studentId)
      .maybeSingle();
    const row = child as { id: string; name: string; parent_id: string } | null;
    const ownsChild =
      !!row &&
      ((user.role === 'parent' && row.parent_id === user.id) ||
        user.role === 'admin');
    const viaProvider =
      row && !ownsChild
        ? await providerAccessFor(db, authUser, studentId)
        : null;
    if (!row || (!ownsChild && !viaProvider)) {
      return NextResponse.json(
        { error: 'Child not found.' },
        { status: 404, headers: noStore }
      );
    }

    const months = termMonths(term);
    const first = months[0] as string;
    const last = months[months.length - 1] as string;
    let summaryInput;
    try {
      summaryInput = await loadVisitsAndNotes(db, studentId, {
        from: monthRange(first).from,
        to: monthRange(last).to,
        fromDate: `${first}-01`,
        toDate: monthAfter(last),
      });
    } catch {
      return NextResponse.json(
        { error: 'Could not load the visits.' },
        { status: 500, headers: noStore }
      );
    }

    const scopes: Scope[] = viaProvider ? viaProvider.scopes : [...SCOPES];
    const shared = sharedParts(scopes);
    const full = buildTermSummary({
      child: { id: row.id, name: row.name },
      term,
      ...summaryInput,
    });
    const summary = viaProvider ? redactTermSummary(full, scopes) : full;

    const { data: updateRow, error: updateError } = await db
      .from('parent_education_updates')
      .select('body, updated_at')
      .eq('student_id', studentId)
      .eq('term', term)
      .maybeSingle();
    const parentUpdate =
      shared.parentUpdate && !updateError && updateRow
        ? {
            body: (updateRow as { body: string }).body,
            updatedAt: (updateRow as { updated_at: string }).updated_at,
          }
        : null;

    if (viaProvider) {
      await logAccess(db, {
        providerId: viaProvider.providerId,
        studentId,
        viewer: authUser,
        action: 'report',
        month: null,
      });
    }

    return NextResponse.json(
      {
        summary,
        parentUpdate,
        shared,
        canWriteUpdate: user.role === 'parent' && row.parent_id === user.id,
        viewer: viaProvider
          ? { kind: viaProvider.kind, name: viaProvider.providerName }
          : null,
      },
      { headers: noStore }
    );
  }
);
