import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { withRateLimit } from '@/lib/api-security';
import { requireTeacher } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  BiometricError,
  finishRegistration,
  getRelyingParty,
} from '@/lib/webauthn-server';

const schema = z.object({
  // The browser's WebAuthn response; its contents are verified
  // cryptographically, so only the outer shape is checked here.
  response: z
    .object({
      id: z.string().min(1).max(1024),
      rawId: z.string().min(1).max(1024),
      type: z.literal('public-key'),
      response: z.object({}).passthrough(),
    })
    .passthrough(),
  challengeToken: z.string().min(1).max(4096),
  deviceName: z.string().max(100).optional(),
  deviceType: z.enum(['ios', 'android', 'web', 'other']).optional(),
});

/**
 * POST /api/biometric/register
 *
 * Finish registering this device for biometric check-in. The server checks
 * the device's response against the challenge it issued and stores only the
 * public key.
 *
 * Body: { response, challengeToken, deviceName?, deviceType? }
 */
export const POST = withRateLimit({
  keyPrefix: 'api:biometric:register',
  max: 10,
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
      const result = await finishRegistration(
        db,
        user.id,
        getRelyingParty(request),
        {
          response: validation.data
            .response as unknown as RegistrationResponseJSON,
          challengeToken: validation.data.challengeToken,
          deviceName: validation.data.deviceName,
          deviceType: validation.data.deviceType,
        }
      );

      return NextResponse.json({
        success: true,
        ...result,
        message: 'This device is now registered for biometric check-in.',
      });
    } catch (error) {
      if (error instanceof BiometricError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      console.error('Biometric registration error:', error);
      return NextResponse.json(
        { error: 'Failed to register this device' },
        { status: 500 }
      );
    }
  })
);
