import '@/lib/server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthIdentity } from '@/lib/teacher-context';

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

export interface Membership {
  providerId: string;
  providerName: string;
  role: 'owner' | 'staff';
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
  const { data: providers } = await db
    .from('providers')
    .select('id, name')
    .in('id', ids);
  const nameById = new Map(
    ((providers ?? []) as Array<{ id: string; name: string }>).map(p => [
      p.id,
      p.name,
    ])
  );
  return rows
    .filter(r => nameById.has(r.provider_id))
    .map(r => ({
      providerId: r.provider_id,
      providerName: nameById.get(r.provider_id) as string,
      role: r.role === 'owner' ? 'owner' : 'staff',
    }));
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
  }>
> {
  if (providerIds.length === 0) {
    return [];
  }
  const { data, error } = await db
    .from('provider_children')
    .select('id, provider_id, student_id, parent_id, granted_at')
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
  }>;
}

/** Whether this person may see this child through a provider. */
export async function providerCanSeeChild(
  db: SupabaseClient,
  identity: AuthIdentity,
  studentId: string
): Promise<boolean> {
  const memberships = await getMemberships(db, identity);
  if (memberships.length === 0) {
    return false;
  }
  const links = await liveChildLinks(
    db,
    memberships.map(m => m.providerId)
  );
  return links.some(l => l.student_id === studentId);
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
