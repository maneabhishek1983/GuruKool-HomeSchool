/**
 * Switches for the two-phone handshake pilot. With the flag off, every
 * handshake route answers 404 and no handshake screen renders, so the app
 * behaves exactly as it did before.
 */

/** The public on/off switch (build-time on the client, runtime on the server). */
export function isHandshakeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE === 'true';
}

/** Families (parent users.id) in the pilot. Server only. */
export function pilotParentIds(): Set<string> {
  return new Set(
    (process.env.HANDSHAKE_PILOT_PARENT_IDS ?? '')
      .split(',')
      .map(id => id.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isPilotFamily(parentId: string): boolean {
  return pilotParentIds().has(parentId.trim().toLowerCase());
}

/** How long a code shown on the parent's phone stays usable. */
export const CODE_TTL_MS = 45_000;
/** How often the parent's screen fetches a new code. */
export const CODE_ROTATE_MS = 30_000;
/** Mid-visit check: due this long after the start (random within). */
export const MID_CHECK_MIN_MS = 15 * 60_000;
export const MID_CHECK_MAX_MS = 30 * 60_000;
/** ...and the teacher then has this long to scan. */
export const MID_CHECK_WINDOW_MS = 10 * 60_000;
/** Wrong codes before a teacher is locked out, and for how long. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 10 * 60_000;
/** Stand-in links last this long unless revoked. */
export const STANDIN_TTL_MS = 12 * 60 * 60_000;
