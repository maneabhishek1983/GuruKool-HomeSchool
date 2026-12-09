import '@/lib/server-only';
import { NextResponse } from 'next/server';
import { isHandshakeEnabled } from './config';
import { HandshakeError } from './service';

/** With the flag off, every handshake route looks like it does not exist. */
export function disabledResponse(): NextResponse | null {
  return isHandshakeEnabled()
    ? null
    : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

export function errorResponse(error: unknown, logLabel: string): NextResponse {
  if (error instanceof HandshakeError) {
    return NextResponse.json(
      {
        success: false,
        code: error.code,
        error: error.message,
        message: error.message,
        ...error.extra,
      },
      { status: error.status }
    );
  }
  // Never log request bodies here: they may hold codes or tokens.
  console.error(
    `${logLabel}:`,
    error instanceof Error ? error.message : 'unknown error'
  );
  return NextResponse.json(
    {
      success: false,
      code: 'SERVER_ERROR',
      error: 'Something went wrong. Please try again.',
    },
    { status: 500 }
  );
}

/**
 * The family a parent-side request acts for. Parents always act for
 * themselves; an admin may name a family (for testing both phones).
 */
export function familyFor(
  user: { id: string; role: string },
  requested: string | null | undefined
): string {
  if (user.role === 'admin' && requested) {
    return requested;
  }
  return user.id;
}

/** Headers for pages and answers that carry a code or a stand-in token. */
export const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};
