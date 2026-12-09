import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { disabledResponse, errorResponse } from '@/lib/handshake/http';
import {
  teacherHandshakeScope,
  toVisitView,
  type HandshakeVisitRow,
} from '@/lib/handshake/service';

/**
 * GET /api/handshake/active – for the teacher's Handshake screen: the open
 * handshake visit (with whether the mid-visit check is due) and the pilot
 * families and children this teacher can start a visit with.
 */
export const GET = requireTeacherOrAdmin(
  async (_request: NextRequest, { authUser }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    try {
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const { teachers, students } = await teacherHandshakeScope(db, authUser);
      const teacherIds = teachers.map(t => t.id);
      let visit = null;
      if (teacherIds.length > 0) {
        const { data } = await db
          .from('handshake_visits')
          .select('*')
          .in('teacher_id', teacherIds)
          .is('ended_at', null)
          .order('started_at', { ascending: false })
          .limit(1);
        const open = (data ?? [])[0] as HandshakeVisitRow | undefined;
        visit = open ? await toVisitView(db, open) : null;
      }
      const families = new Map<string, { id: string; name: string }[]>();
      for (const s of students) {
        const list = families.get(s.parent_id) ?? [];
        list.push({ id: s.id, name: s.name });
        families.set(s.parent_id, list);
      }
      return NextResponse.json(
        {
          success: true,
          visit,
          families: [...families.entries()].map(([familyId, children]) => ({
            familyId,
            students: children,
          })),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } catch (error) {
      return errorResponse(error, 'Handshake active');
    }
  }
);
