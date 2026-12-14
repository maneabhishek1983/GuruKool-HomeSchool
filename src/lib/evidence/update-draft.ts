import { formatMinutesShort } from '@/lib/evidence/report';
import type { TermSummary } from '@/lib/evidence/term';

/**
 * A first draft of the parent's term update, made from the term summary.
 *
 * The template draft is always available and uses only the recorded
 * figures. An optional AI rewording (off unless PARENT_UPDATE_AI=on) may
 * change the wording but not the facts: every number in its text must
 * already be in the template draft, or the template draft is used instead.
 * The parent always reads and edits the draft before saving; nothing here
 * saves anything.
 */

/** Lines the parent completes in their own words. */
export const PROMPTS = [
  'What went well: ',
  'What we found harder: ',
  'What comes next: ',
];

function list(items: string[]): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function templateDraft(
  summary: TermSummary,
  childFirstName: string
): string {
  const { totals } = summary;
  const so = summary.inProgress ? ' so far' : '';
  const lines: string[] = [];

  if (totals.visits === 0) {
    lines.push(
      `${childFirstName} has had no tutor visits recorded this term${so}.`
    );
  } else {
    lines.push(
      `This term${so}, ${childFirstName} has had ${totals.visits} tutor visit${
        totals.visits === 1 ? '' : 's'
      }, ${formatMinutesShort(totals.minutes)} in total, with at least one visit in ${
        totals.weeksWithVisits
      } of the ${totals.weeksSoFar} week${totals.weeksSoFar === 1 ? '' : 's'}${so}.`
    );
    const months = summary.months.filter(m => !m.future && m.minutes > 0);
    if (months.length > 1) {
      lines.push(
        `By month: ${list(
          months.map(m => `${m.label} ${formatMinutesShort(m.minutes)}`)
        )}.`
      );
    }
    if (summary.byTutor.length > 0) {
      lines.push(
        list(
          summary.byTutor.map(
            t =>
              `${t.tutor} taught ${formatMinutesShort(t.minutes)} over ${t.visits} visit${
                t.visits === 1 ? '' : 's'
              }`
          )
        ) + '.'
      );
    }
    if (summary.subjects.length > 0) {
      lines.push(
        `Lesson notes record ${list(
          summary.subjects
            .slice(0, 6)
            .map(s => `${s.subject} on ${s.days} day${s.days === 1 ? '' : 's'}`)
        )}.`
      );
    }
  }

  return [lines.join(' '), '', ...PROMPTS].join('\n');
}

/** Every number in a piece of text, as written ("21", "1.5"). */
export function numbersIn(text: string): string[] {
  return text.match(/\d+(?:\.\d+)?/g) ?? [];
}

/**
 * True when every number in `candidate` also appears in `source`, so the
 * rewording added no figure of its own.
 */
export function numbersMatch(candidate: string, source: string): boolean {
  const allowed = new Set(numbersIn(source));
  return numbersIn(candidate).every(n => allowed.has(n));
}

/**
 * Replace the child's and tutors' names with neutral labels before text
 * leaves for an AI provider, and put them back afterwards.
 */
export function pseudonymise(
  text: string,
  names: string[]
): { text: string; restore: (s: string) => string } {
  const pairs = names
    .filter(n => n.trim().length > 1)
    .sort((a, b) => b.length - a.length)
    .map((name, i) => ({ name, label: `NAME_${i}` }));
  let out = text;
  for (const p of pairs) {
    out = out.split(p.name).join(p.label);
  }
  return {
    text: out,
    restore: s => pairs.reduce((acc, p) => acc.split(p.label).join(p.name), s),
  };
}

export function aiEnabled(): boolean {
  return process.env.PARENT_UPDATE_AI === 'on' && !!process.env.OPENAI_API_KEY;
}

/**
 * Reword the template draft with an AI model, keeping every fact. Returns
 * null on any failure or if the reworded text adds a number; the caller
 * then uses the template draft.
 */
export async function aiReword(
  draft: string,
  names: string[]
): Promise<string | null> {
  if (!aiEnabled()) {
    return null;
  }
  const masked = pseudonymise(draft, names);
  try {
    const { default: OpenAI } = await import('openai');
    const client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      timeout: 15000,
    });
    const res = await client.chat.completions.create({
      model: process.env.PARENT_UPDATE_AI_MODEL || 'gpt-4o-mini',
      temperature: 0.3,
      max_tokens: 400,
      messages: [
        {
          role: 'system',
          content: [
            "Rewrite a home-educating parent's term update so it reads naturally, in plain UK English, written by the parent.",
            'Rules: keep every fact and every number exactly as given; add no new facts, numbers, dates, subjects or judgements;',
            'keep labels like NAME_0 and NAME_1 exactly as they are; keep the three lines that start "What went well:",',
            '"What we found harder:" and "What comes next:" unchanged at the end; no headings, no emoji, under 150 words.',
          ].join(' '),
        },
        { role: 'user', content: masked.text },
      ],
    });
    const text = res.choices[0]?.message?.content?.trim();
    if (!text) {
      return null;
    }
    const restored = masked.restore(text);
    if (!numbersMatch(restored, draft) || /NAME_\w+/.test(restored)) {
      return null;
    }
    if (!PROMPTS.every(p => restored.includes(p.trim()))) {
      return null;
    }
    return restored;
  } catch {
    return null;
  }
}
