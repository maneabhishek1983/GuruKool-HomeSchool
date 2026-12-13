/**
 * "Share on WhatsApp" links. These open WhatsApp with a message ready to
 * send; the person picks the chat or group and presses send themselves.
 * Nothing is sent to WhatsApp by GuruKool, and no WhatsApp account or
 * API is involved.
 *
 * Keep messages short and personal data to the minimum: a child's first
 * name, times, and a link. Never lesson notes, surnames or codes.
 */

const WA = 'https://wa.me/';

export function whatsappShareUrl(text: string): string {
  return `${WA}?text=${encodeURIComponent(text)}`;
}

const firstName = (name: string | null | undefined) =>
  name?.trim().split(/\s+/)[0] ?? '';

export function standInMessage(url: string, standInName: string): string {
  const who = firstName(standInName);
  return [
    `${who ? `Hi ${who}, here` : 'Here'} is the GuruKool link for today's tutor visit.`,
    'When the tutor arrives, open it and let them scan the code on screen.',
    'It works for 12 hours.',
    url,
  ].join('\n');
}

export function invitationMessage(url: string, tutorName: string): string {
  const who = firstName(tutorName);
  return [
    `${who ? `Hi ${who}, I've` : "I've"} added you as a tutor on GuruKool, where we keep a record of visits.`,
    'Open this link to set your password and sign in:',
    url,
  ].join('\n');
}

export function visitSummaryMessage(visit: {
  tutor: string;
  child: string;
  startedAt: string;
  endedAt: string;
  minutes: number;
}): string {
  const date = new Date(visit.startedAt).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });
  const h = Math.floor(visit.minutes / 60);
  const m = Math.round(visit.minutes % 60);
  const length = h ? `${h} h ${m} min` : `${m} min`;
  return `${firstName(visit.child) || 'Lesson'} with ${visit.tutor}, ${date}, ${clock(
    visit.startedAt
  )}–${clock(visit.endedAt)} (${length}). Recorded in GuruKool.`;
}

export function providerRequestMessage(
  providerName: string,
  parentEmail: string
): string {
  return [
    `Hello, ${providerName} uses GuruKool to record tutor visits.`,
    `Please sign in at https://www.gurukool.co.uk/login with ${parentEmail} and choose which children's visit records to share with us. You can stop sharing at any time.`,
  ].join('\n\n');
}
