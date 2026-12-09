import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireParentOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { isPilotFamily, STANDIN_TTL_MS } from '@/lib/handshake/config';
import { newStandinToken, sha256 } from '@/lib/handshake/crypto';
import {
  disabledResponse,
  errorResponse,
  familyFor,
  PRIVATE_HEADERS,
} from '@/lib/handshake/http';

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  familyId: z.string().min(1).max(64).optional(),
});

interface LinkRow {
  id: string;
  parent_id: string;
  standin_name: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

const view = (l: LinkRow) => ({
  id: l.id,
  name: l.standin_name,
  expiresAt: l.expires_at,
  revokedAt: l.revoked_at,
  createdAt: l.created_at,
});

const notFound = () =>
  NextResponse.json(
    { success: false, code: 'NOT_FOUND', error: 'Not found' },
    { status: 404 }
  );

/** GET – the family's stand-in links (never the tokens or their hashes). */
export const GET = requireParentOrAdmin(
  async (request: NextRequest, { user }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    try {
      const family = familyFor(
        user,
        new URL(request.url).searchParams.get('familyId')
      );
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const { data } = await db
        .from('handshake_standin_links')
        .select(
          'id, parent_id, standin_name, expires_at, revoked_at, created_at'
        )
        .eq('parent_id', family)
        .order('created_at', { ascending: false })
        .limit(20);
      return NextResponse.json({
        success: true,
        links: ((data ?? []) as LinkRow[]).map(view),
      });
    } catch (error) {
      return errorResponse(error, 'Handshake stand-in list');
    }
  }
);

/**
 * POST – create a named stand-in link, valid for 12 hours. The token is
 * returned once, in the link's #fragment (never sent to a server in logs or
 * referrers); only its SHA-256 is stored.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:handshake:standin',
  max: 10,
})(
  requireParentOrAdmin(async (request: NextRequest, { user }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    const parsed = createSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID',
          error: 'Enter the stand-in’s name.',
        },
        { status: 400 }
      );
    }
    try {
      const family = familyFor(user, parsed.data.familyId);
      if (!isPilotFamily(family)) {
        return notFound();
      }
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const token = newStandinToken();
      const { data, error } = await db
        .from('handshake_standin_links')
        .insert({
          parent_id: family,
          standin_name: parsed.data.name,
          token_hash: sha256(token),
          expires_at: new Date(Date.now() + STANDIN_TTL_MS).toISOString(),
        })
        .select(
          'id, parent_id, standin_name, expires_at, revoked_at, created_at'
        )
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? 'no row');
      }
      const origin = new URL(request.url).origin;
      return NextResponse.json(
        {
          success: true,
          token,
          url: `${origin}/handshake/standin#${token}`,
          link: view(data as LinkRow),
        },
        { headers: PRIVATE_HEADERS }
      );
    } catch (error) {
      return errorResponse(error, 'Handshake stand-in create');
    }
  })
);

/** DELETE ?id= – revoke a stand-in link now. */
export const DELETE = requireParentOrAdmin(
  async (request: NextRequest, { user }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    try {
      const params = new URL(request.url).searchParams;
      const id = params.get('id');
      const family = familyFor(user, params.get('familyId'));
      if (!id) {
        return notFound();
      }
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const { data } = await db
        .from('handshake_standin_links')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', id)
        .eq('parent_id', family)
        .is('revoked_at', null)
        .select('id');
      if ((data ?? []).length === 0) {
        return notFound();
      }
      return NextResponse.json({ success: true });
    } catch (error) {
      return errorResponse(error, 'Handshake stand-in revoke');
    }
  }
);
