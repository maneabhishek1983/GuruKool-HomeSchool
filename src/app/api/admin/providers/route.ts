import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { emailMatchesDomain, isEmail, normEmail } from '@/lib/provider/access';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/** GET /api/admin/providers – every provider, with staff and child counts. */
export const GET = requireAdmin(async () => {
  const db = getSupabaseAdmin() as unknown as SupabaseClient;
  const [providers, members, children] = await Promise.all([
    // '*' so this works before migration 030 adds kind/email_domain.
    db.from('providers').select('*').order('created_at', { ascending: false }),
    db.from('provider_members').select('provider_id, email, role, user_id'),
    db.from('provider_children').select('provider_id').is('revoked_at', null),
  ]);
  if (providers.error) {
    return NextResponse.json(
      { error: 'Could not load providers.' },
      { status: 500 }
    );
  }
  const memberRows = (members.data ?? []) as Array<{
    provider_id: string;
    email: string;
    role: string;
    user_id: string | null;
  }>;
  const childRows = (children.data ?? []) as Array<{ provider_id: string }>;
  return NextResponse.json({
    providers: (
      (providers.data ?? []) as Array<{
        id: string;
        name: string;
        contact_email: string | null;
        created_at: string;
        kind?: string | null;
        email_domain?: string | null;
      }>
    ).map(p => ({
      id: p.id,
      name: p.name,
      kind: p.kind === 'council' ? 'council' : 'provider',
      emailDomain: p.email_domain ?? null,
      contactEmail: p.contact_email,
      createdAt: p.created_at,
      members: memberRows
        .filter(m => m.provider_id === p.id)
        .map(m => ({ email: m.email, role: m.role, signedIn: !!m.user_id })),
      children: childRows.filter(c => c.provider_id === p.id).length,
    })),
  });
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().max(254),
  contactEmail: z.string().trim().max(254).optional(),
  kind: z.enum(['provider', 'council']).default('provider'),
  emailDomain: z.string().trim().max(253).optional(),
});

/** POST /api/admin/providers { name, ownerEmail, contactEmail? } */
export const POST = withRateLimit({
  keyPrefix: 'api:admin:providers',
  max: 20,
})(
  requireAdmin(async (request: NextRequest, { user }) => {
    const parsed = createSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Give the provider a name (2–120 characters) and an email.' },
        { status: 400 }
      );
    }
    const ownerEmail = normEmail(parsed.data.ownerEmail);
    const contactEmail = parsed.data.contactEmail
      ? normEmail(parsed.data.contactEmail)
      : ownerEmail;
    if (!isEmail(ownerEmail) || !isEmail(contactEmail)) {
      return NextResponse.json(
        { error: 'Enter a valid email address.' },
        { status: 400 }
      );
    }

    const kind = parsed.data.kind;
    const domain = (parsed.data.emailDomain ?? '')
      .toLowerCase()
      .replace(/^@/, '');
    if (kind === 'council') {
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
        return NextResponse.json(
          {
            error:
              "Enter the council's email domain, for example reading.gov.uk.",
          },
          { status: 400 }
        );
      }
      if (!emailMatchesDomain(ownerEmail, domain)) {
        return NextResponse.json(
          { error: `The owner's email must end in @${domain}.` },
          { status: 400 }
        );
      }
    }

    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { data: provider, error } = await db
      .from('providers')
      .insert({
        name: parsed.data.name,
        contact_email: contactEmail,
        created_by: user.id,
        ...(kind === 'council' ? { kind, email_domain: domain } : {}),
      })
      .select('id, name')
      .single();
    if (error || !provider) {
      return NextResponse.json(
        { error: 'Could not create the provider.' },
        { status: 500 }
      );
    }
    const { error: memberError } = await db.from('provider_members').insert({
      provider_id: (provider as { id: string }).id,
      email: ownerEmail,
      role: 'owner',
      added_by: user.id,
    });
    if (memberError) {
      return NextResponse.json(
        { error: 'The provider was created, but adding its owner failed.' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true, provider }, { status: 201 });
  })
);
