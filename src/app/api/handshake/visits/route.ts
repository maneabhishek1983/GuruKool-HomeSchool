import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import { disabledResponse, errorResponse } from '@/lib/handshake/http';
import { toVisitView, type HandshakeVisitRow } from '@/lib/handshake/service';

/**
 * GET /api/handshake/visits[?id=][&familyId=]
 *
 * The shared record: start, mid-visit check, end, mode and client answer.
 * Parents see their own family's visits; teachers see visits they ran.
 * An admin passing familyId sees that family's; otherwise their own as a
 * teacher. Anything outside that scope is a 404, never someone else's data.
 */
export const GET = requireAuth(
  async (request: NextRequest, { user, authUser }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    try {
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const params = new URL(request.url).searchParams;
      const id = params.get('id');
      const requestedFamily = params.get('familyId');

      let column: 'parent_id' | 'teacher_id';
      let scope: string[];
      if (user.role === 'parent') {
        column = 'parent_id';
        scope = [user.id];
      } else if (user.role === 'admin' && requestedFamily) {
        column = 'parent_id';
        scope = [requestedFamily];
      } else {
        column = 'teacher_id';
        scope = (await getTeacherRecordsForUser(db, authUser)).map(t => t.id);
      }
      if (scope.length === 0) {
        return id
          ? NextResponse.json(
              { success: false, code: 'NOT_FOUND', error: 'Visit not found.' },
              { status: 404 }
            )
          : NextResponse.json({ success: true, visits: [] });
      }

      let query = db.from('handshake_visits').select('*').in(column, scope);
      if (id) {
        query = query.eq('id', id);
      }
      const { data } = await query
        .order('started_at', { ascending: false })
        .limit(id ? 1 : 20);
      const rows = (data ?? []) as HandshakeVisitRow[];

      if (id) {
        const row = rows[0];
        if (!row) {
          return NextResponse.json(
            { success: false, code: 'NOT_FOUND', error: 'Visit not found.' },
            { status: 404 }
          );
        }
        return NextResponse.json(
          { success: true, visit: await toVisitView(db, row) },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }
      const visits = [];
      for (const row of rows) {
        visits.push(await toVisitView(db, row));
      }
      return NextResponse.json(
        { success: true, visits },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (error) {
      return errorResponse(error, 'Handshake visits');
    }
  }
);
