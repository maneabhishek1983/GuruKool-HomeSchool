import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** The build currently deployed, for open pages to compare with their own. */
export function GET() {
  return NextResponse.json(
    { buildId: process.env.VERCEL_GIT_COMMIT_SHA || 'local' },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
