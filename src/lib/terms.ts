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

const TERM_MONTHS: Record<TermName, number[]> = {
  Autumn: [9, 10, 11, 12],
  Spring: [1, 2, 3],
  Summer: [4, 5, 6, 7, 8],
};

/** "Autumn 2026" -> ["2026-09", "2026-10", "2026-11", "2026-12"] */
export function termMonths(term: string): string[] {
  const [name, year] = term.split(' ') as [TermName, string];
  return (TERM_MONTHS[name] ?? []).map(
    m => `${year}-${String(m).padStart(2, '0')}`
  );
}

/** The terms before and after, for navigation. */
export function adjacentTerm(term: string, step: 1 | -1): string {
  const order: TermName[] = ['Spring', 'Summer', 'Autumn'];
  const [name, yearText] = term.split(' ') as [TermName, string];
  let i = order.indexOf(name) + step;
  let year = Number(yearText);
  if (i > 2) {
    i = 0;
    year += 1;
  } else if (i < 0) {
    i = 2;
    year -= 1;
  }
  return `${order[i]} ${year}`;
}
