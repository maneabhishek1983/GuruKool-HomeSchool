import type { SupabaseClient } from '@supabase/supabase-js';
import { MID_CHECK_WINDOW_MS } from './config';

/**
 * Close the handshake visit that belongs to a session which has just ended,
 * whichever way it ended (the parent's "End session", another check-out
 * method, or the handshake end scan). Without this the visit stays under
 * "Happening now" until the tutor scans again.
 *
 * Never throws: a failure here must not undo the check-out itself.
 */
export async function closeHandshakeVisitForSession(
  db: SupabaseClient,
  sessionId: string,
  endedAt: string
): Promise<void> {
  try {
    const { data } = await db
      .from('handshake_visits')
      .select('id, mid_check_status, mid_check_due_at')
      .eq('session_id', sessionId)
      .is('ended_at', null)
      .maybeSingle();
    const visit = data as {
      id: string;
      mid_check_status: string;
      mid_check_due_at: string;
    } | null;
    if (!visit) {
      return;
    }
    const end = new Date(endedAt).getTime();
    const midStatus =
      visit.mid_check_status === 'pending'
        ? end > new Date(visit.mid_check_due_at).getTime() + MID_CHECK_WINDOW_MS
          ? 'missed'
          : 'not_due'
        : visit.mid_check_status;
    await db
      .from('handshake_visits')
      .update({ ended_at: endedAt, mid_check_status: midStatus })
      .eq('id', visit.id)
      .is('ended_at', null);
  } catch (error) {
    console.error(
      'Could not close the handshake visit:',
      error instanceof Error ? error.message : 'unknown error'
    );
  }
}
