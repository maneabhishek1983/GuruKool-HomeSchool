import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireParent } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { isTerm } from '@/lib/terms';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const MAX = 4000;

const schema = z.object({
  studentId: z.string().uuid(),
  term: z.string().refine(isTerm, 'Term must look like "Autumn 2026".'),
  body: z.string().max(MAX * 2),
});

/**
 * PUT /api/parent/education-updates { studentId, term, body }
 *
 * The parent's own account of a term's education for one child: what they
 * covered, how it went, what comes next. It appears in the child's monthly
 * report, so anyone the parent shares that report with reads it too. An
 * empty body deletes it.
 */
export const PUT = withRateLimit({
  keyPrefix: 'api:parent:education-updates',
  max: 30,
})(
  requireParent(async (request: NextRequest, { user }) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: `An update can be up to ${MAX} characters.` },
        { status: 400 }
      );
    }
    const body = parsed.data.body.trim();
    if (body.length > MAX) {
      return NextResponse.json(
        { error: `An update can be up to ${MAX} characters.` },
        { status: 400 }
      );
    }

    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { data: child } = await db
      .from('students')
      .select('id, parent_id')
      .eq('id', parsed.data.studentId)
      .maybeSingle();
    if (!child || (child as { parent_id: string }).parent_id !== user.id) {
      return NextResponse.json({ error: 'Child not found.' }, { status: 404 });
    }

    const { data: existing } = await db
      .from('parent_education_updates')
      .select('id')
      .eq('student_id', parsed.data.studentId)
      .eq('term', parsed.data.term)
      .maybeSingle();
    const now = new Date().toISOString();

    if (!body) {
      if (existing) {
        await db
          .from('parent_education_updates')
          .delete()
          .eq('id', (existing as { id: string }).id);
      }
      return NextResponse.json({ success: true, update: null });
    }

    const result = existing
      ? await db
          .from('parent_education_updates')
          .update({ body, updated_at: now })
          .eq('id', (existing as { id: string }).id)
          .select('term, body, updated_at')
          .maybeSingle()
      : await db
          .from('parent_education_updates')
          .insert({
            parent_id: user.id,
            student_id: parsed.data.studentId,
            term: parsed.data.term,
            body,
            created_at: now,
            updated_at: now,
          })
          .select('term, body, updated_at')
          .maybeSingle();
    if (result.error || !result.data) {
      return NextResponse.json(
        { error: 'Could not save your update. Try again.' },
        { status: 500 }
      );
    }
    const row = result.data as {
      term: string;
      body: string;
      updated_at: string;
    };
    return NextResponse.json({
      success: true,
      update: { term: row.term, body: row.body, updatedAt: row.updated_at },
    });
  })
);
