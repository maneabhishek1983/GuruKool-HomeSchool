import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireParent } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { isTerm, termMonths } from '@/lib/terms';
import { monthRange } from '@/lib/evidence/report';
import { loadVisitsAndNotes } from '@/lib/evidence/load';
import { buildTermSummary } from '@/lib/evidence/term';
import { aiReword, templateDraft } from '@/lib/evidence/update-draft';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const schema = z.object({
  studentId: z.string().uuid(),
  term: z.string().refine(isTerm),
});

function monthAfter(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12
    ? `${y + 1}-01-01`
    : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/**
 * POST /api/parent/education-updates/draft { studentId, term }
 *
 * A first draft of the parent's term update from the child's recorded
 * visits. Saves nothing: the parent edits it and saves it themselves.
 * source is 'template' (figures only) or 'ai' (reworded, same figures).
 */
export const POST = withRateLimit({
  keyPrefix: 'api:parent:education-updates:draft',
  max: 10,
})(
  requireParent(async (request: NextRequest, { user }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Choose a child and a term.' },
        { status: 400 }
      );
    }
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { data: child } = await db
      .from('students')
      .select('id, name, parent_id')
      .eq('id', parsed.data.studentId)
      .maybeSingle();
    const row = child as { id: string; name: string; parent_id: string } | null;
    if (!row || row.parent_id !== user.id) {
      return NextResponse.json({ error: 'Child not found.' }, { status: 404 });
    }

    const months = termMonths(parsed.data.term);
    const first = months[0] as string;
    const last = months[months.length - 1] as string;
    let loaded;
    try {
      loaded = await loadVisitsAndNotes(db, row.id, {
        from: monthRange(first).from,
        to: monthRange(last).to,
        fromDate: `${first}-01`,
        toDate: monthAfter(last),
      });
    } catch {
      return NextResponse.json(
        { error: 'Could not load the visits.' },
        { status: 500 }
      );
    }

    const summary = buildTermSummary({
      child: { id: row.id, name: row.name },
      term: parsed.data.term,
      ...loaded,
    });
    const firstName = row.name.trim().split(/\s+/)[0] || row.name;
    const template = templateDraft(summary, firstName);
    const reworded = await aiReword(template, [
      firstName,
      ...summary.byTutor.map(t => t.tutor),
    ]);

    return NextResponse.json(
      {
        draft: reworded ?? template,
        source: reworded ? 'ai' : 'template',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  })
);
