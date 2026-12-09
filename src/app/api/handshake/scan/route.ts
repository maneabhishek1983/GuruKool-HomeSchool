import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { disabledResponse, errorResponse } from '@/lib/handshake/http';
import {
  claimIdempotency,
  finishIdempotency,
  handleScan,
} from '@/lib/handshake/service';

const schema = z
  .object({
    code: z
      .string()
      .regex(/^\d{6}$/, 'Six digits')
      .optional(),
    token: z.string().min(10).max(200).optional(),
    studentId: z.string().min(1).max(64).optional(),
    intent: z.literal('end').optional(),
    idempotencyKey: z.string().min(8).max(100),
    location: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100000).optional(),
      })
      .optional(),
  })
  .refine(v => Boolean(v.code) !== Boolean(v.token), {
    message: 'Send the six-digit code or the QR token',
  });

/**
 * POST /api/handshake/scan – the teacher scanned or typed the family's code.
 * The server decides whether it starts the visit, answers the mid-visit
 * check or ends it. 200 { step, visit, message } · 400 bad/expired/used code
 * · 403 not assigned · 409 already checked in / choose a child · 429 locked.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:handshake:scan',
  max: 20,
})(
  requireTeacherOrAdmin(async (request: NextRequest, { authUser }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: 'INVALID', error: 'Enter the six-digit code.' },
        { status: 400 }
      );
    }
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { idempotencyKey, ...input } = parsed.data;

    try {
      const claim = await claimIdempotency(db, authUser.id, idempotencyKey);
      if (claim.state === 'done') {
        return NextResponse.json(claim.response, { status: claim.httpStatus });
      }
      if (claim.state === 'pending') {
        return NextResponse.json(
          {
            success: false,
            code: 'IN_PROGRESS',
            error: 'Still working on your last tap…',
          },
          { status: 409 }
        );
      }
    } catch (error) {
      return errorResponse(error, 'Handshake scan');
    }

    let status = 200;
    let payload: unknown;
    try {
      const result = await handleScan(db, authUser, input);
      payload = { success: true, ...result };
    } catch (error) {
      const response = errorResponse(error, 'Handshake scan');
      status = response.status;
      payload = await response.json();
    }
    await finishIdempotency(db, authUser.id, idempotencyKey, status, payload);
    return NextResponse.json(payload, { status });
  })
);
