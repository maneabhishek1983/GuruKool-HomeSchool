import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireTeacher } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  beginAuthentication,
  beginRegistration,
  BiometricError,
  getRelyingParty,
} from '@/lib/webauthn-server';

const schema = z.object({
  action: z.enum(['register', 'authenticate']),
});

/**
 * POST /api/biometric/challenge
 *
 * Start a device-biometric registration or sign-in for the signed-in
 * teacher. Returns WebAuthn options for the browser and a signed, short-lived
 * token that must be sent back with the browser's response.
 *
 * Body: { action: 'register' | 'authenticate' }
 */
export const POST = withRateLimit({
  keyPrefix: 'api:biometric:challenge',
  max: 30,
})(
  requireTeacher(async (request: NextRequest, { user }) => {
    try {
      const body = await request.json().catch(() => null);
      const validation = schema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            details: validation.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }

      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const rp = getRelyingParty(request);

      const result =
        validation.data.action === 'register'
          ? await beginRegistration(db, user, rp)
          : await beginAuthentication(db, user.id, rp);

      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof BiometricError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      console.error('Biometric challenge error:', error);
      return NextResponse.json(
        { error: 'Failed to start biometric verification' },
        { status: 500 }
      );
    }
  })
);
