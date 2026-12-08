/**
 * Device biometrics for teacher check-in (fingerprint, Face ID, Windows
 * Hello), using the browser's WebAuthn API through @simplewebauthn/browser.
 *
 * The biometric never leaves the device. The device verifies it locally and
 * signs a one-time challenge from the server; the server checks that
 * signature. This file only starts the browser prompt and relays its result.
 */

import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/browser';
import { apiFetch } from '@/lib/api-client';

export interface BiometricCredential {
  id?: string;
  credentialId: string;
  deviceName: string;
  deviceType?: string;
  createdAt?: string;
  lastUsedAt?: string | null;
  isActive?: boolean;
}

/** What the browser hands back after a successful biometric prompt. */
export interface BiometricAssertion {
  response: AuthenticationResponseJSON;
  challengeToken: string;
}

async function readError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => null);
  return new Error(body?.error || body?.message || fallback);
}

/** Turn the browser's WebAuthn errors into something a teacher can act on. */
function describeBrowserError(error: unknown, action: string): Error {
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') {
      return new Error(`${action} was cancelled or timed out.`);
    }
    if (error.name === 'InvalidStateError') {
      return new Error('This device is already registered.');
    }
    if (error.name === 'SecurityError') {
      return new Error(
        'Biometric check-in is not available on this web address.'
      );
    }
    return error;
  }
  return new Error(`${action} failed.`);
}

export class BiometricService {
  /** Does this browser support WebAuthn at all? */
  static isSupported(): boolean {
    return typeof window !== 'undefined' && browserSupportsWebAuthn();
  }

  /** Is there a built-in fingerprint or face sensor we can use? */
  static async isPlatformAuthenticatorAvailable(): Promise<boolean> {
    if (!this.isSupported()) {
      return false;
    }
    try {
      return await platformAuthenticatorIsAvailable();
    } catch {
      return false;
    }
  }

  static getDeviceType(): 'ios' | 'android' | 'web' | 'other' {
    if (typeof navigator === 'undefined') {
      return 'other';
    }
    const userAgent = navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(userAgent)) {
      return 'ios';
    }
    if (/android/.test(userAgent)) {
      return 'android';
    }
    return 'web';
  }

  static getDeviceName(): string {
    if (typeof navigator === 'undefined') {
      return 'This device';
    }
    const userAgent = navigator.userAgent;
    if (/iPhone/.test(userAgent)) {
      return 'iPhone';
    }
    if (/iPad/.test(userAgent)) {
      return 'iPad';
    }
    if (/Android/.test(userAgent)) {
      return 'Android phone';
    }
    if (/Macintosh/.test(userAgent)) {
      return 'Mac';
    }
    if (/Windows/.test(userAgent)) {
      return 'Windows PC';
    }
    return 'This device';
  }

  /** What to call the sensor on this device. */
  static getBiometricTypeDescription(): string {
    switch (this.getDeviceType()) {
      case 'ios':
        return 'Face ID or Touch ID';
      case 'android':
        return 'fingerprint or face unlock';
      default:
        return 'device biometrics';
    }
  }

  /**
   * Register this device. Shows the system biometric prompt once.
   * `_teacherId` is kept for older callers; the server uses the session.
   */
  static async register(_teacherId?: string): Promise<BiometricCredential> {
    if (!(await this.isPlatformAuthenticatorAvailable())) {
      throw new Error(
        'This device has no fingerprint or face sensor set up for the browser.'
      );
    }

    const challengeResponse = await apiFetch('/api/biometric/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'register' }),
    });
    if (!challengeResponse.ok) {
      throw await readError(challengeResponse, 'Could not start registration');
    }
    const { options, challengeToken } = await challengeResponse.json();

    let response;
    try {
      response = await startRegistration({ optionsJSON: options });
    } catch (error) {
      throw describeBrowserError(error, 'Registration');
    }

    const registerResponse = await apiFetch('/api/biometric/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        response,
        challengeToken,
        deviceName: this.getDeviceName(),
        deviceType: this.getDeviceType(),
      }),
    });
    if (!registerResponse.ok) {
      throw await readError(registerResponse, 'Could not register this device');
    }
    const result = await registerResponse.json();

    return {
      credentialId: result.credentialId,
      deviceName: result.deviceName,
      deviceType: this.getDeviceType(),
    };
  }

  /**
   * Show the biometric prompt and return the signed result for the server
   * to verify. Nothing is trusted until the server has checked it.
   */
  static async authenticate(_teacherId?: string): Promise<BiometricAssertion> {
    if (!this.isSupported()) {
      throw new Error('Biometric check-in is not supported in this browser.');
    }

    const challengeResponse = await apiFetch('/api/biometric/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'authenticate' }),
    });
    if (!challengeResponse.ok) {
      throw await readError(
        challengeResponse,
        'Could not start biometric verification'
      );
    }
    const { options, challengeToken } = await challengeResponse.json();

    try {
      const response = await startAuthentication({ optionsJSON: options });
      return { response, challengeToken };
    } catch (error) {
      throw describeBrowserError(error, 'Biometric verification');
    }
  }

  /** Devices registered by the signed-in teacher. */
  static async listCredentials(
    _teacherId?: string
  ): Promise<BiometricCredential[]> {
    try {
      const response = await apiFetch('/api/biometric/credentials');
      if (!response.ok) {
        return [];
      }
      const result = await response.json();
      return (result.credentials || []).map(
        (row: Record<string, unknown>): BiometricCredential => ({
          id: String(row.id ?? ''),
          credentialId: String(row.credential_id ?? row.credentialId ?? ''),
          deviceName: String(row.device_name ?? row.deviceName ?? 'Device'),
          deviceType: String(row.device_type ?? row.deviceType ?? 'other'),
          createdAt: (row.created_at as string | undefined) ?? '',
          lastUsedAt: (row.last_used_at as string | null | undefined) ?? null,
          isActive: row.is_active !== false,
        })
      );
    } catch (error) {
      console.error('Error fetching biometric devices:', error);
      return [];
    }
  }

  /** Stop a device being used for biometric check-in. */
  static async revokeCredential(credentialId: string): Promise<void> {
    const response = await apiFetch('/api/biometric/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credentialId }),
    });
    if (!response.ok) {
      throw await readError(response, 'Could not remove this device');
    }
  }
}
