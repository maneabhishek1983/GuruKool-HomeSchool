import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const CONTACT = 'info@softsyncos.com';

/**
 * Retired. The form behind this route never delivered messages and logged
 * the sender's details. It now stores and logs nothing and points callers
 * to the email address on /contact.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: `This form is no longer used. Please email ${CONTACT}.`,
      code: 'GONE',
      contact: CONTACT,
    },
    { status: 410 }
  );
}
