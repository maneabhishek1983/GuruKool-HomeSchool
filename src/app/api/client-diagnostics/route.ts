import { NextRequest, NextResponse } from 'next/server';
import { withRateLimit } from '@/lib/api-security';

export const dynamic = 'force-dynamic';

/**
 * Device-state reports from the browser (camera size, playback state), for
 * problems that only happen on someone's phone. They hold no images, face
 * data or personal details, and are size-capped.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:client-diagnostics',
  max: 20,
})(async (request: NextRequest) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const text = JSON.stringify(body ?? null);
  if (text.length > 2000) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  console.info(
    '[client-diagnostics]',
    request.headers.get('user-agent')?.slice(0, 120) ?? '',
    text
  );
  return NextResponse.json({ ok: true });
});
