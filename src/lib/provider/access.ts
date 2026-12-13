import '@/lib/server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthIdentity } from '@/lib/teacher-context';
import { scopesOf, type Scope } from '@/lib/provider/scopes';

/**
 * Who may see what in a provider account (migration 029).
 *
 *   - Staff are matched to a provider by email. A member row starts with
 *     only the email; the first time that person signs in with the same,
 *     confirmed address, their user id is filled in.
 *   - A provider sees a child only while the child's parent has an
 *     unrevoked consent row in provider_children.
 *
 * All functions take the service-role client: the tables have no RLS
 * policies, so these checks are the only way in.
 */

export type ProviderKind = 'provider' | 'council';

export interface Membership {
  providerId: string;
  providerName: string;
  role: 'owner' | 'staff';
  /** 'council' for a local authority (migration 030); else 'provider'. */
  kind: ProviderKind;
}

/** The part of an email address after the @, lower-case. */
export function emailDomain(email: string): string {
  return normEmail(email).split('@')[1] ?? '';
}

/**
 * Council staff must use the council's own domain, or a subdomain of it,
 * so a parent cannot be led to share with someone posing as the council.
 */
export function emailMatchesDomain(email: string, domain: string): boolean {
  const d = emailDomain(email);
  const want = domain.trim().toLowerCase();
  return !!want && (d === want || d.endsWith(`.${want}`));
}

interface ProviderRow {
  id: string;
  name: string;
  kind?: string | null;
  email_domain?: string | null;
}

export function normEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

/** The providers the signed-in person works for. */
export async function getMemberships(
  db: SupabaseClient,
  identity: AuthIdentity
): Promise<Membership[]> {
  const email = normEmail(identity.email);
  const confirmed = !!email && !!identity.email_confirmed_at;

  const { data: byUser, error } = await db
    .from('provider_members')
    .select('provider_id, email, user_id, role')
    .eq('user_id', identity.id);
  if (error) {
    throw new Error(`Could not load provider membership: ${error.message}`);
  }
  const rows = [...((byUser ?? []) as MemberRow[])];

  if (confirmed) {
    const { data: byEmail } = await db
      .from('provider_members')
      .select('provider_id, email, user_id, role')
      .eq('email', email)
      .is('user_id', null);
    for (const row of (byEmail ?? []) as MemberRow[]) {
      const { error: linkError } = await db
        .from('provider_members')
        .update({ user_id: identity.id })
        .eq('provider_id', row.provider_id)
        .eq('email', row.email)
        .is('user_id', null);
      if (!linkError) {
        rows.push({ ...row, user_id: identity.id });
      }
    }
  }

  if (rows.length === 0) {
    return [];
  }
  const ids = [...new Set(rows.map(r => r.provider_id))];
  // '*' so this keeps working before migration 030 adds kind/email_domain.
  const { data: providers } = await db
    .from('providers')
    .select('*')
    .in('id', ids);
  const byId = new Map(
    ((providers ?? []) as ProviderRow[]).map(p => [p.id, p])
  );
  return rows.flatMap(r => {
    const p = byId.get(r.provider_id);
    if (!p) {
      return [];
    }
    const kind: ProviderKind = p.kind === 'council' ? 'council' : 'provider';
    // A council member whose address is not on the council's domain is
    // never let in, even if a row exists.
    if (
      kind === 'council' &&
      !emailMatchesDomain(r.email, p.email_domain ?? '')
    ) {
      return [];
    }
    return [
      {
        providerId: r.provider_id,
        providerName: p.name,
        role: r.role === 'owner' ? ('owner' as const) : ('staff' as const),
        kind,
      },
    ];
  });
}

interface MemberRow {
  provider_id: string;
  email: string;
  user_id: string | null;
  role: string;
}

/** Children a provider may see now, with the consent row's id. */
export async function liveChildLinks(
  db: SupabaseClient,
  providerIds: string[]
): Promise<
  Array<{
    id: string;
    provider_id: string;
    student_id: string;
    parent_id: string;
    granted_at: string;
    scopes?: string[] | null;
  }>
> {
  if (providerIds.length === 0) {
    return [];
  }
  // '*' so scopes (migration 031) come back when they exist.
  const { data, error } = await db
    .from('provider_children')
    .select('*')
    .in('provider_id', providerIds)
    .is('revoked_at', null);
  if (error) {
    throw new Error(`Could not load linked children: ${error.message}`);
  }
  return (data ?? []) as Array<{
    id: string;
    provider_id: string;
    student_id: string;
    parent_id: string;
    granted_at: string;
    scopes?: string[] | null;
  }>;
}

/**
 * The membership through which this person may see this child now, or
 * null. Used to allow a report and to record who opened it.
 */
export async function providerAccessFor(
  db: SupabaseClient,
  identity: AuthIdentity,
  studentId: string
): Promise<(Membership & { scopes: Scope[] }) | null> {
  const memberships = await getMemberships(db, identity);
  if (memberships.length === 0) {
    return null;
  }
  const links = await liveChildLinks(
    db,
    memberships.map(m => m.providerId)
  );
  const link = links.find(l => l.student_id === studentId);
  const membership = link
    ? memberships.find(m => m.providerId === link.provider_id)
    : undefined;
  return membership && link ? { ...membership, scopes: scopesOf(link) } : null;
}

/** Whether this person may see this child through a provider. */
export async function providerCanSeeChild(
  db: SupabaseClient,
  identity: AuthIdentity,
  studentId: string
): Promise<boolean> {
  return !!(await providerAccessFor(db, identity, studentId));
}

/**
 * Record that provider or council staff opened a child's records. The
 * parent sees these. Never fails the request it records.
 */
export async function logAccess(
  db: SupabaseClient,
  entry: {
    providerId: string;
    studentId: string;
    viewer: AuthIdentity;
    action: 'report' | 'csv';
    month: string | null;
  }
): Promise<void> {
  try {
    await db.from('provider_access_log').insert({
      provider_id: entry.providerId,
      student_id: entry.studentId,
      viewer_user_id: entry.viewer.id,
      viewer_email: normEmail(entry.viewer.email) || null,
      action: entry.action,
      month: entry.month,
    });
  } catch {
    // Logging must not block the report; the table may not exist yet.
  }
}

/**
 * The provider a request is about: the one named by `providerId`, or the
 * person's only provider. Null when they are not a member of it.
 */
export async function resolveMembership(
  db: SupabaseClient,
  identity: AuthIdentity,
  providerId: string | null | undefined
): Promise<{ membership: Membership | null; all: Membership[] }> {
  const all = await getMemberships(db, identity);
  const membership = providerId
    ? (all.find(m => m.providerId === providerId) ?? null)
    : (all[0] ?? null);
  return { membership, all };
}
