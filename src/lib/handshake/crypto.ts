import '@/lib/server-only';
import { createHash, createHmac, randomBytes, randomInt } from 'crypto';

/**
 * Codes are made here, on the server, from Node's cryptographic random
 * source. Only keyed hashes are stored; the plain values go once to the
 * family's screen and are never logged.
 */

function secret(): string {
  const value = process.env.HANDSHAKE_CODE_SECRET ?? '';
  if (value.length < 32) {
    throw new Error('HANDSHAKE_CODE_SECRET is not set (32+ characters).');
  }
  return value;
}

/** Six digits, 000000–999999. */
export function newSixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** 128-bit token for the QR image. */
export function newQrToken(): string {
  return `GKH:${randomBytes(16).toString('base64url')}`;
}

/**
 * 256-bit token for a stand-in link, as hex. Links are shared by WhatsApp,
 * which strips underscores it reads as italics, so the token must contain
 * only letters and digits.
 */
export function newStandinToken(): string {
  return randomBytes(32).toString('hex');
}

/** Keyed hash for codes and QR tokens. */
export function hashCode(value: string): string {
  return createHmac('sha256', secret()).update(value.trim()).digest('hex');
}

/** Plain SHA-256 for stand-in link tokens. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** A random whole number of milliseconds in [min, max]. */
export function randomMs(min: number, max: number): number {
  return randomInt(min, max + 1);
}
