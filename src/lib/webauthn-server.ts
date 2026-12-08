import '@/lib/server-only';
import type { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  issueChallengeToken,
  verifyChallengeToken,
} from '@/lib/webauthn-challenge-token';

/**
 * Device biometrics (fingerprint, Face ID, Windows Hello) through WebAuthn.
 *
 * The browser never sends a fingerprint or face. The device checks the
 * biometric locally and signs a one-time challenge with a private key that
 * cannot leave it; the server holds only the matching public key.
 *
 * Everything security-relevant is verified here with @simplewebauthn/server:
 * the challenge, the origin, the relying-party id, user verification and the
 * signature. Credentials are stored per sign-in account (`users.id`).
 */

const RP_NAME = 'GuruKool';
const MAX_CREDENTIALS_PER_USER = 5;

export interface RelyingParty {
  /** Hostname the passkey is bound to, e.g. `gurukool.example`. */
  rpID: string;
  /** Full origin the browser must report, e.g. `https://gurukool.example`. */
  origin: string;
}

export class BiometricError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400
  ) {
    super(message);
    this.name = 'BiometricError';
  }
}

/**
 * The relying party for this request, taken from the host the request was
 * served on — never from a header the page's script controls. A passkey is
 * bound to this hostname, so one registered on production does not work on a
 * preview deployment, and the reverse.
 */
export function getRelyingParty(request: NextRequest | Request): RelyingParty {
  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = (forwardedHost ?? request.headers.get('host') ?? '')
    .split(',')[0]
    ?.trim();
  if (!host) {
    throw new BiometricError('Could not determine the site address', 500);
  }

  const hostname = host.replace(/:\d+$/, '');
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim();
  const protocol = forwardedProto ?? (isLocal ? 'http' : 'https');

  return { rpID: hostname, origin: `${protocol}://${host}` };
}

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const buffer = Buffer.from(value, 'base64url');
  const bytes = new Uint8Array(new ArrayBuffer(buffer.length));
  bytes.set(buffer);
  return bytes;
}

interface StoredCredential {
  id: string;
  credential_id: string;
  public_key: string;
  counter: number | string | null;
  transports: string[] | null;
  device_name: string | null;
}

async function listActiveCredentials(
  db: SupabaseClient,
  userId: string
): Promise<StoredCredential[]> {
  const { data, error } = await db
    .from('teacher_biometric_credentials')
    .select('id, credential_id, public_key, counter, transports, device_name')
    .eq('teacher_id', userId)
    .eq('is_active', true);

  if (error) {
    throw new BiometricError('Could not read registered devices', 500);
  }
  return (data ?? []) as StoredCredential[];
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export async function beginRegistration(
  db: SupabaseClient,
  user: { id: string; email: string },
  rp: RelyingParty
): Promise<{
  options: PublicKeyCredentialCreationOptionsJSON;
  challengeToken: string;
}> {
  const existing = await listActiveCredentials(db, user.id);
  if (existing.length >= MAX_CREDENTIALS_PER_USER) {
    throw new BiometricError(
      `You can register up to ${MAX_CREDENTIALS_PER_USER} devices. Remove one first.`
    );
  }

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.rpID,
    userName: user.email || user.id,
    userDisplayName: user.email || 'Teacher',
    userID: fromBase64Url(Buffer.from(user.id, 'utf8').toString('base64url')),
    attestationType: 'none',
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      userVerification: 'required',
      residentKey: 'preferred',
    },
    excludeCredentials: existing.map(credential => ({
      id: credential.credential_id,
      ...(credential.transports
        ? {
            transports: credential.transports as AuthenticatorTransportFuture[],
          }
        : {}),
    })),
    timeout: 60000,
  });

  return {
    options,
    challengeToken: issueChallengeToken({
      challenge: options.challenge,
      userId: user.id,
      action: 'register',
    }),
  };
}

export async function finishRegistration(
  db: SupabaseClient,
  userId: string,
  rp: RelyingParty,
  input: {
    response: RegistrationResponseJSON;
    challengeToken: string;
    deviceName?: string | undefined;
    deviceType?: 'ios' | 'android' | 'web' | 'other' | undefined;
  }
): Promise<{ credentialId: string; deviceName: string }> {
  let expectedChallenge: string;
  try {
    expectedChallenge = verifyChallengeToken(input.challengeToken, {
      userId,
      action: 'register',
    }).challenge;
  } catch {
    throw new BiometricError(
      'The registration request expired. Please try again.',
      401
    );
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: input.response,
      expectedChallenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    });
  } catch (error) {
    console.error('WebAuthn registration verification failed:', error);
    throw new BiometricError('This device could not be verified.', 400);
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw new BiometricError('This device could not be verified.', 400);
  }

  const { credential } = verification.registrationInfo;
  const deviceName = input.deviceName?.trim() || 'This device';

  const { error } = await db.from('teacher_biometric_credentials').insert({
    teacher_id: userId,
    credential_id: credential.id,
    public_key: toBase64Url(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ?? input.response.response.transports,
    device_name: deviceName.slice(0, 100),
    device_type: input.deviceType ?? 'other',
    is_active: true,
  });

  if (error) {
    if (error.code === '23505') {
      throw new BiometricError('This device is already registered.', 409);
    }
    console.error('Error storing biometric credential:', error);
    throw new BiometricError('Could not save this device.', 500);
  }

  return { credentialId: credential.id, deviceName };
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

export async function beginAuthentication(
  db: SupabaseClient,
  userId: string,
  rp: RelyingParty
): Promise<{
  options: PublicKeyCredentialRequestOptionsJSON;
  challengeToken: string;
}> {
  const credentials = await listActiveCredentials(db, userId);
  if (credentials.length === 0) {
    throw new BiometricError(
      'No device is registered for biometric check-in yet.',
      404
    );
  }

  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: credentials.map(credential => ({
      id: credential.credential_id,
      ...(credential.transports
        ? {
            transports: credential.transports as AuthenticatorTransportFuture[],
          }
        : {}),
    })),
    userVerification: 'required',
    timeout: 60000,
  });

  return {
    options,
    challengeToken: issueChallengeToken({
      challenge: options.challenge,
      userId,
      action: 'authenticate',
    }),
  };
}

/**
 * Verify a WebAuthn assertion for the signed-in user. Resolves with the
 * device name on success and throws BiometricError otherwise.
 */
export async function verifyAssertion(
  db: SupabaseClient,
  userId: string,
  rp: RelyingParty,
  input: { response: AuthenticationResponseJSON; challengeToken: string }
): Promise<{ credentialId: string; deviceName: string }> {
  let expectedChallenge: string;
  try {
    expectedChallenge = verifyChallengeToken(input.challengeToken, {
      userId,
      action: 'authenticate',
    }).challenge;
  } catch {
    throw new BiometricError(
      'The biometric request expired. Please try again.',
      401
    );
  }

  const credentials = await listActiveCredentials(db, userId);
  const stored = credentials.find(
    credential => credential.credential_id === input.response.id
  );
  if (!stored) {
    throw new BiometricError(
      'This device is not registered for biometric check-in.',
      404
    );
  }

  const storedCounter = Number(stored.counter ?? 0);

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: input.response,
      expectedChallenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: {
        id: stored.credential_id,
        publicKey: fromBase64Url(stored.public_key),
        counter: storedCounter,
        ...(stored.transports
          ? { transports: stored.transports as AuthenticatorTransportFuture[] }
          : {}),
      },
    });
  } catch (error) {
    // Includes a signature counter that went backwards (a cloned key).
    console.error('WebAuthn assertion verification failed:', error);
    throw new BiometricError('Biometric verification failed.', 401);
  }

  if (!verification.verified) {
    throw new BiometricError('Biometric verification failed.', 401);
  }

  const newCounter = verification.authenticationInfo.newCounter;

  // Passkeys synced by Apple or Google always report 0: there is no counter
  // to advance, and the library has already accepted that case.
  let update = db
    .from('teacher_biometric_credentials')
    .update({ counter: newCounter, last_used_at: new Date().toISOString() })
    .eq('id', stored.id);
  if (newCounter > 0) {
    // Only succeed if nobody else advanced the counter since we read it.
    update = update.eq('counter', storedCounter);
  }
  const { data: updated, error: updateError } = await update.select('id');

  if (updateError || !updated || updated.length === 0) {
    throw new BiometricError(
      'Biometric verification could not be completed. Please try again.',
      409
    );
  }

  return {
    credentialId: stored.credential_id,
    deviceName: stored.device_name ?? 'This device',
  };
}
