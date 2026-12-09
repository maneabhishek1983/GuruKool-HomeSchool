import {
  invitationMessage,
  standInMessage,
  visitSummaryMessage,
  whatsappShareUrl,
} from '../whatsapp';

describe('WhatsApp share links', () => {
  it('builds a wa.me link with the text encoded', () => {
    const url = whatsappShareUrl('Hi & bye\nhttps://x.test/?a=1');
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(url.split('text=')[1] as string)).toBe(
      'Hi & bye\nhttps://x.test/?a=1'
    );
  });

  it('greets the stand-in by first name and includes the link', () => {
    const text = standInMessage('https://gk.test/s/abc', 'Grandma Rose');
    expect(text).toContain('Hi Grandma,');
    expect(text).toContain('https://gk.test/s/abc');
    expect(text).toContain('12 hours');
  });

  it('works without a name', () => {
    expect(invitationMessage('https://gk.test/i/1', '')).toMatch(
      /^I've added you/
    );
  });

  it('uses only the child’s first name in a visit summary', () => {
    const text = visitSummaryMessage({
      tutor: 'Ms Patel',
      child: 'Amir Khan',
      startedAt: new Date(2026, 11, 9, 13, 3).toISOString(),
      endedAt: new Date(2026, 11, 9, 14, 24).toISOString(),
      minutes: 81,
    });
    expect(text).toBe(
      'Amir with Ms Patel, Wed 9 Dec, 13:03–14:24 (1 h 21 min). Recorded in GuruKool.'
    );
    expect(text).not.toContain('Khan');
  });
});
