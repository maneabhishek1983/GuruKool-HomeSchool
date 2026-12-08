import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withRateLimit } from '@/lib/api-security';
import { resolveRequestAuth } from '@/lib/request-auth';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import { loadTimesheet, type TimesheetScope } from '@/lib/timesheet-data';
import type { SupabaseClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const querySchema = z.object({
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

/**
 * GET /api/timesheet
 *
 * The signed-in user's time record: a teacher sees the sessions they worked,
 * a parent sees the sessions worked for their children. Each line carries
 * the student, teacher, duration and, where a single hourly rate applies,
 * the amount.
 *
 * Query: `month` + `year` (calendar month, UTC) or `from` + `to` (ISO
 * timestamps). Defaults to the current month.
 */
export const GET = withRateLimit({
  keyPrefix: 'api:timesheet:get',
  max: 60,
})(async (request: NextRequest) => {
  try {
    const auth = await resolveRequestAuth(request);
    if (!auth) {
      return NextResponse.json(
        { error: 'Unauthorized', code: 'AUTH_REQUIRED' },
        { status: 401 }
      );
    }

    const params = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = querySchema.safeParse(params);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Validation failed',
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const now = new Date();
    let from: Date;
    let to: Date;
    if (parsed.data.from && parsed.data.to) {
      from = new Date(parsed.data.from);
      to = new Date(parsed.data.to);
    } else {
      const year = parsed.data.year ?? now.getUTCFullYear();
      const month = parsed.data.month ?? now.getUTCMonth() + 1;
      from = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
      to = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    }
    if (to.getTime() < from.getTime()) {
      return NextResponse.json(
        { error: 'Validation failed', details: { to: ['Must be after from'] } },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin() as unknown as SupabaseClient;
    const { data: profile } = await admin
      .from('users')
      .select('role')
      .eq('id', auth.authUser.id)
      .maybeSingle();
    const role = (profile as { role?: string } | null)?.role;

    let scope: TimesheetScope;
    if (role === 'teacher') {
      const teachers = await getTeacherRecordsForUser(admin, auth.authUser);
      scope = {
        teacherIds: teachers.map(teacher => teacher.id),
        teacherUserId: auth.authUser.id,
      };
    } else if (role === 'parent') {
      scope = { parentId: auth.authUser.id };
    } else {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message: 'Timesheets are available to teachers and parents.',
        },
        { status: 403 }
      );
    }

    const result = await loadTimesheet(admin, scope, { from, to });

    return NextResponse.json({
      role,
      from: from.toISOString(),
      to: to.toISOString(),
      ...result,
    });
  } catch (error) {
    console.error('Error loading timesheet:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
});
