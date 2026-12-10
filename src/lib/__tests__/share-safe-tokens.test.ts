jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/supabase-server', () => ({ getSupabaseAdmin: jest.fn() }));

import { newStandinToken } from '../handshake/crypto';
import { InvitationService } from '@/services/invitation.service';

/**
 * Links with these tokens are sent by WhatsApp, SMS and email. WhatsApp
 * turns _text_ into italics and drops the underscores, which broke
 * invitation links, so tokens must be letters and digits only.
 */
describe('tokens shared in links', () => {
  const SAFE = /^[0-9a-f]{64}$/;

  it('stand-in tokens are 64 hex characters', () => {
    for (let i = 0; i < 200; i++) {
      expect(newStandinToken()).toMatch(SAFE);
    }
  });

  it('invitation tokens are 64 hex characters', () => {
    for (let i = 0; i < 200; i++) {
      expect(InvitationService.generateSecureToken()).toMatch(SAFE);
    }
  });

  it('tokens differ every time', () => {
    const seen = new Set(
      Array.from({ length: 100 }, () => InvitationService.generateSecureToken())
    );
    expect(seen.size).toBe(100);
  });
});
