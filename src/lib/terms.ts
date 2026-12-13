/**
 * School terms in England, as parents name them: Autumn (September to
 * December), Spring (January to March) and Summer (April to August).
 * Used to label a parent's termly education update.
 */
export type TermName = 'Autumn' | 'Spring' | 'Summer';

export function termOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const year = y ?? new Date().getFullYear();
  const mm = m ?? 1;
  const name: TermName = mm >= 9 ? 'Autumn' : mm <= 3 ? 'Spring' : 'Summer';
  return `${name} ${year}`;
}

export function termOfDate(date: Date = new Date()): string {
  const london = date.toLocaleDateString('en-CA', {
    timeZone: 'Europe/London',
  });
  return termOfMonth(london.slice(0, 7));
}

export function isTerm(value: string): boolean {
  return /^(Autumn|Spring|Summer) \d{4}$/.test(value);
}
