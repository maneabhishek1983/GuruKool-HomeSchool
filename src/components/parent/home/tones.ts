/**
 * A soft colour for each child, so they are easy to tell apart at a glance
 * (avatar, card edge, subject chips, week dots). Picked by the child's place
 * in the list, so two children never share one until there are more than five.
 */
export interface ChildTone {
  /** Soft background for the avatar and chips. */
  bg: string;
  /** Text on that background (meets 4.5:1). */
  fg: string;
  /** Card edge and week-strip dot. */
  edge: string;
  /** Very soft tint for the child card's header zone. */
  zone: string;
}

export const CHILD_TONES: ChildTone[] = [
  { bg: '#E7EFEA', fg: '#1F4B3B', edge: '#3F7A5E', zone: '#F2F6F4' }, // sage
  { bg: '#FBEFD6', fg: '#7A4F00', edge: '#D99B26', zone: '#FCF8EE' }, // marigold
  { bg: '#E2EDF7', fg: '#1D4A73', edge: '#4F86B8', zone: '#F3F8FC' }, // sky
  { bg: '#F6E5DD', fg: '#843A22', edge: '#C26B4F', zone: '#FCF6F3' }, // clay
  { bg: '#ECE5F1', fg: '#56306A', edge: '#9068A8', zone: '#F8F5FA' }, // heather
];

export function toneFor(index: number): ChildTone {
  return CHILD_TONES[
    ((index % CHILD_TONES.length) + CHILD_TONES.length) % CHILD_TONES.length
  ] as ChildTone;
}

/** "Good morning" / "Good afternoon" / "Good evening". */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}
