import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  disabledResponse,
  errorResponse,
  PRIVATE_HEADERS,
} from '@/lib/handshake/http';
import { findStandinLink, issueCode } from '@/lib/handshake/service';

const schema = z.object({
  token: z.string().min(20).max(200),
  mode: z.enum(['in_person', 'online']).default('in_person'),
});

/**
 * POST /api/handshake/standin/code – no sign-in; the stand-in link's token
 * is the credential. Issues the family's code labelled with the stand-in's
 * name from the database. Unknown, expired or revoked links get 404.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:handshake:standin-code',
  max: 30,
})(async (request: NextRequest) => {
  const off = disabledResponse();
  if (off) {
    return off;
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, code: 'NOT_FOUND', error: 'This link is not valid.' },
      { status: 404, headers: PRIVATE_HEADERS }
    );
  }
  try {
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const link = await findStandinLink(db, parsed.data.token);
    if (!link) {
      return NextResponse.json(
        {
          success: false,
          code: 'NOT_FOUND',
          error:
            'This link has expired or been switched off. Ask the parent for a new one.',
        },
        { status: 404, headers: PRIVATE_HEADERS }
      );
    }
    const issued = await issueCode(db, {
      parentId: link.parent_id,
      mode: parsed.data.mode,
      shownBy: link.standin_name,
      standinLinkId: link.id,
    });
    return NextResponse.json(
      {
        success: true,
        ...issued,
        standinName: link.standin_name,
        linkExpiresAt: link.expires_at,
      },
      { headers: PRIVATE_HEADERS }
    );
  } catch (error) {
    return errorResponse(error, 'Handshake stand-in code');
  }
});
