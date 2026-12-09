import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireParentOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  disabledResponse,
  errorResponse,
  familyFor,
} from '@/lib/handshake/http';
import {
  claimIdempotency,
  finishIdempotency,
  recordClientResponse,
} from '@/lib/handshake/service';

const schema = z.object({
  visitId: z.string().min(1).max(64),
  response: z.enum(['agree', 'question']),
  question: z.string().max(1000).optional(),
  idempotencyKey: z.string().min(8).max(100),
  familyId: z.string().min(1).max(64).optional(),
});

/**
 * POST /api/handshake/response – the family's "Agree" / "Ask a question"
 * after a visit. Recorded once with its time; a repeat with the same key
 * returns the first answer.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:handshake:response',
  max: 20,
})(
  requireParentOrAdmin(async (request: NextRequest, { user }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: 'INVALID', error: 'Invalid request' },
        { status: 400 }
      );
    }
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { idempotencyKey, visitId, response, question, familyId } =
      parsed.data;
    try {
      const claim = await claimIdempotency(db, user.id, idempotencyKey);
      if (claim.state === 'done') {
        return NextResponse.json(claim.response, { status: claim.httpStatus });
      }
      if (claim.state === 'pending') {
        return NextResponse.json(
          { success: false, code: 'IN_PROGRESS', error: 'Still saving…' },
          { status: 409 }
        );
      }
    } catch (error) {
      return errorResponse(error, 'Handshake response');
    }

    let status = 200;
    let payload: unknown;
    try {
      const visit = await recordClientResponse(
        db,
        familyFor(user, familyId),
        visitId,
        response,
        question
      );
      payload = { success: true, visit };
    } catch (error) {
      const res = errorResponse(error, 'Handshake response');
      status = res.status;
      payload = await res.json();
    }
    await finishIdempotency(db, user.id, idempotencyKey, status, payload);
    return NextResponse.json(payload, { status });
  })
);
