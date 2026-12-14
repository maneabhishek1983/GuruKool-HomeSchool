import { buildTermSummary } from '@/lib/evidence/term';
import type { VisitInput } from '@/lib/evidence/report';
import {
  PROMPTS,
  aiEnabled,
  aiReword,
  numbersMatch,
  pseudonymise,
  templateDraft,
} from '@/lib/evidence/update-draft';

const v = (over: Partial<VisitInput>): VisitInput => ({
  id: over.id ?? 'v',
  tutor: 'Ms Patel',
  startedAt: '2026-10-06T13:00:00Z',
  endedAt: '2026-10-06T14:00:00Z',
  minutes: 60,
  method: 'qr_code',
  ...over,
});

const summary = buildTermSummary({
  child: { id: 'c', name: 'Aisha Khan' },
  term: 'Autumn 2026',
  now: new Date('2026-10-20T12:00:00Z'),
  visits: [
    v({ id: 'a' }),
    v({
      id: 'b',
      startedAt: '2026-09-15T09:00:00Z',
      endedAt: '2026-09-15T10:30:00Z',
      minutes: 90,
      tutor: 'Mr Lee',
    }),
  ],
  notes: [{ date: '2026-10-06', title: 'Maths', activities: [], notes: null }],
});

describe('templateDraft', () => {
  const draft = templateDraft(summary, 'Aisha');

  it('uses only recorded figures and ends with the parent prompts', () => {
    expect(draft).toContain('Aisha has had 2 tutor visits');
    expect(draft).toContain('so far');
    expect(draft).toContain('Mr Lee');
    expect(draft).toContain('Ms Patel');
    expect(draft).toContain('Maths on 1 day');
    for (const p of PROMPTS) {
      expect(draft).toContain(p.trim());
    }
  });

  it('says plainly when there are no visits', () => {
    const empty = buildTermSummary({
      child: { id: 'c', name: 'Aisha' },
      term: 'Autumn 2026',
      now: new Date('2026-10-20T12:00:00Z'),
      visits: [],
      notes: [],
    });
    expect(templateDraft(empty, 'Aisha')).toMatch(
      /no tutor visits recorded this term so far/
    );
  });
});

describe('number check', () => {
  it('accepts reworded text with the same numbers', () => {
    expect(
      numbersMatch('Over 2 visits she did 2h 30m.', 'We had 2 visits, 2h 30m.')
    ).toBe(true);
  });
  it('rejects a number the source does not have', () => {
    expect(numbersMatch('She had 3 visits.', 'She had 2 visits.')).toBe(false);
  });
});

describe('pseudonymise', () => {
  it('masks names and restores them', () => {
    const m = pseudonymise('Aisha met Ms Patel.', ['Aisha', 'Ms Patel']);
    expect(m.text).not.toContain('Aisha');
    expect(m.text).not.toContain('Patel');
    expect(m.restore(m.text)).toBe('Aisha met Ms Patel.');
  });
});

describe('aiReword', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('is off unless the flag and key are both set', async () => {
    delete process.env.PARENT_UPDATE_AI;
    process.env.OPENAI_API_KEY = 'x';
    expect(aiEnabled()).toBe(false);
    await expect(aiReword('text 1', [])).resolves.toBeNull();
    process.env.PARENT_UPDATE_AI = 'on';
    delete process.env.OPENAI_API_KEY;
    expect(aiEnabled()).toBe(false);
  });
});
