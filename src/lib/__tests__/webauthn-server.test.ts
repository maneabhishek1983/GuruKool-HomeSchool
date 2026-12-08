/**
 * @jest-environment node
 *
 * Exercises the real @simplewebauthn/server verification with a software
 * authenticator built here from Node's crypto: an ES256 key pair, a "none"
 * attestation, and signed assertions. Nothing in the verification path is
 * mocked, so a wrong key encoding, challenge, origin or signature fails.
 */
import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import {
  beginAuthentication,
  beginRegistration,
  BiometricError,
  finishRegistration,
  getRelyingParty,
  verifyAssertion,
} from '@/lib/webauthn-server';
import { FakeDb } from '@/test-utils/fake-db';

const RP = { rpID: 'gurukool.test', origin: 'https://gurukool.test' };
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 't@x.test' };

const b64url = (value: Buffer | Uint8Array) =>
  Buffer.from(value).toString('base64url');
const sha256 = (value: Buffer | string) =>
  crypto.createHash('sha256').update(value).digest();

/** A minimal platform authenticator: one ES256 credential. */
class SoftwareAuthenticator {
  readonly credentialId = crypto.randomBytes(32);
  private readonly keys = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  counter = 0;

  constructor(private readonly rp = RP) {}

  private cosePublicKey(): Uint8Array {
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    return isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, Buffer.from(jwk.x as string, 'base64url')],
        [-3, Buffer.from(jwk.y as string, 'base64url')],
      ])
    );
  }

  private clientData(type: string, challenge: string, origin = this.rp.origin) {
    return Buffer.from(
      JSON.stringify({ type, challenge, origin, crossOrigin: false })
    );
  }

  private authData(options: { attested: boolean; userVerified?: boolean }) {
    const flags =
      0x01 | // user present
      (options.userVerified === false ? 0 : 0x04) | // user verified
      (options.attested ? 0x40 : 0);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const parts = [sha256(this.rp.rpID), Buffer.from([flags]), counter];
    if (options.attested) {
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(this.credentialId.length);
      parts.push(
        Buffer.alloc(16), // AAGUID
        idLength,
        this.credentialId,
        Buffer.from(this.cosePublicKey())
      );
    }
    return Buffer.concat(parts);
  }

  register(challenge: string): RegistrationResponseJSON {
    const clientDataJSON = this.clientData('webauthn.create', challenge);
    const attestationObject = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, never>>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, never>()],
        ['authData', new Uint8Array(this.authData({ attested: true }))],
      ])
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ['internal'],
      },
    };
  }

  assert(
    challenge: string,
    options: { origin?: string; userVerified?: boolean } = {}
  ): AuthenticationResponseJSON {
    const clientDataJSON = this.clientData(
      'webauthn.get',
      challenge,
      options.origin
    );
    const authenticatorData = this.authData({
      attested: false,
      ...(options.userVerified === undefined
        ? {}
        : { userVerified: options.userVerified }),
    });
    const signature = crypto.sign(
      'sha256',
      Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
      this.keys.privateKey
    );
    return {
      id: b64url(this.credentialId),
      rawId: b64url(this.credentialId),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authenticatorData),
        signature: b64url(signature),
      },
    };
  }
}

const asClient = (db: FakeDb) => db as unknown as SupabaseClient;

async function registerDevice(db: FakeDb, device: SoftwareAuthenticator) {
  const { options, challengeToken } = await beginRegistration(
    asClient(db),
    USER,
    RP
  );
  return finishRegistration(asClient(db), USER.id, RP, {
    response: device.register(options.challenge),
    challengeToken,
    deviceName: 'Test phone',
    deviceType: 'android',
  });
}

describe('device biometrics (WebAuthn) on the server', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-secret-at-least-16-chars';
  });

  it('registers a device and stores only its public key', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();

    const result = await registerDevice(db, device);

    expect(result).toEqual({
      credentialId: b64url(device.credentialId),
      deviceName: 'Test phone',
    });
    const [stored] = db.rows('teacher_biometric_credentials');
    expect(stored).toMatchObject({
      teacher_id: USER.id,
      credential_id: b64url(device.credentialId),
      device_type: 'android',
      transports: ['internal'],
      is_active: true,
    });
    expect(typeof stored?.public_key).toBe('string');
  });

  it('accepts a genuine biometric assertion', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const { options, challengeToken } = await beginAuthentication(
      asClient(db),
      USER.id,
      RP
    );
    expect(options.allowCredentials?.[0]?.id).toBe(b64url(device.credentialId));

    device.counter = 1;
    const result = await verifyAssertion(asClient(db), USER.id, RP, {
      response: device.assert(options.challenge),
      challengeToken,
    });

    expect(result.deviceName).toBe('Test phone');
    expect(db.rows('teacher_biometric_credentials')[0]).toMatchObject({
      counter: 1,
    });
  });

  it('accepts passkeys that never advance their counter', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { options, challengeToken } = await beginAuthentication(
        asClient(db),
        USER.id,
        RP
      );
      await expect(
        verifyAssertion(asClient(db), USER.id, RP, {
          response: device.assert(options.challenge), // counter stays 0
          challengeToken,
        })
      ).resolves.toMatchObject({ deviceName: 'Test phone' });
    }
  });

  const expectRejected = async (
    promise: Promise<unknown>,
    status: number
  ): Promise<void> => {
    await expect(promise).rejects.toBeInstanceOf(BiometricError);
    await expect(promise).rejects.toMatchObject({ status });
  };

  it('rejects a signature made by a different key', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const impostor = new SoftwareAuthenticator();
    Object.assign(impostor, { credentialId: device.credentialId });

    const { options, challengeToken } = await beginAuthentication(
      asClient(db),
      USER.id,
      RP
    );
    await expectRejected(
      verifyAssertion(asClient(db), USER.id, RP, {
        response: impostor.assert(options.challenge),
        challengeToken,
      }),
      401
    );
  });

  it('rejects an assertion for a different challenge', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const first = await beginAuthentication(asClient(db), USER.id, RP);
    const second = await beginAuthentication(asClient(db), USER.id, RP);

    await expectRejected(
      verifyAssertion(asClient(db), USER.id, RP, {
        response: device.assert(first.options.challenge),
        challengeToken: second.challengeToken,
      }),
      401
    );
  });

  it('rejects an assertion made on another website', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const { options, challengeToken } = await beginAuthentication(
      asClient(db),
      USER.id,
      RP
    );
    await expectRejected(
      verifyAssertion(asClient(db), USER.id, RP, {
        response: device.assert(options.challenge, {
          origin: 'https://evil.example',
        }),
        challengeToken,
      }),
      401
    );
  });

  it('rejects an assertion without a biometric check', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const { options, challengeToken } = await beginAuthentication(
      asClient(db),
      USER.id,
      RP
    );
    await expectRejected(
      verifyAssertion(asClient(db), USER.id, RP, {
        response: device.assert(options.challenge, { userVerified: false }),
        challengeToken,
      }),
      401
    );
  });

  it("rejects another teacher's device", async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const otherUser = '22222222-2222-4222-8222-222222222222';
    await expectRejected(beginAuthentication(asClient(db), otherUser, RP), 404);
  });

  it('rejects a tampered challenge token', async () => {
    const db = new FakeDb();
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    const { options, challengeToken } = await beginAuthentication(
      asClient(db),
      USER.id,
      RP
    );
    await expectRejected(
      verifyAssertion(asClient(db), USER.id, RP, {
        response: device.assert(options.challenge),
        challengeToken: `${challengeToken}x`,
      }),
      401
    );
  });

  it('will not register a device that is already registered', async () => {
    const db = new FakeDb(
      {},
      {
        beforeInsert: (table, row, rows) => {
          if (
            table === 'teacher_biometric_credentials' &&
            rows.some(existing => existing.credential_id === row.credential_id)
          ) {
            throw { code: '23505', message: 'duplicate key' };
          }
        },
      }
    );
    const device = new SoftwareAuthenticator();
    await registerDevice(db, device);

    // A second registration response for the same credential.
    const again = await beginRegistration(asClient(db), USER, RP);
    await expectRejected(
      finishRegistration(asClient(db), USER.id, RP, {
        response: device.register(again.options.challenge),
        challengeToken: again.challengeToken,
      }),
      409
    );
  });
});

describe('getRelyingParty', () => {
  const request = (headers: Record<string, string>) =>
    new Request('https://ignored.example/api', { headers });

  it('uses the host the request was served on', () => {
    expect(
      getRelyingParty(
        request({ host: 'gurukool.example', 'x-forwarded-proto': 'https' })
      )
    ).toEqual({ rpID: 'gurukool.example', origin: 'https://gurukool.example' });
  });

  it('keeps the port in the origin but not in the relying-party id', () => {
    expect(getRelyingParty(request({ host: 'localhost:3000' }))).toEqual({
      rpID: 'localhost',
      origin: 'http://localhost:3000',
    });
  });

  it('ignores the Origin header, which page script controls', () => {
    expect(
      getRelyingParty(
        request({ host: 'gurukool.example', origin: 'https://evil.example' })
      ).origin
    ).toBe('https://gurukool.example');
  });
});
