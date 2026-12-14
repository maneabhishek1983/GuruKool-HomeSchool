let reply = '';
const create = jest.fn(async () => ({
  choices: [{ message: { content: reply } }],
}));
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: { completions: { create } },
  })),
}));

import { PROMPTS, aiReword } from '@/lib/evidence/update-draft';

const draft = [
  'This term, Aisha has had 2 tutor visits, 2h 30m in total.',
  '',
  ...PROMPTS,
].join('\n');

describe('aiReword with AI on', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.PARENT_UPDATE_AI = 'on';
    process.env.OPENAI_API_KEY = 'test';
    create.mockClear();
  });
  afterAll(() => {
    process.env = { ...saved };
  });

  it('sends no names and keeps a reword with the same figures', async () => {
    reply = [
      'NAME_0 had 2 tutor visits this term, 2h 30m altogether.',
      '',
      ...PROMPTS,
    ].join('\n');
    const out = await aiReword(draft, ['Aisha']);
    const sent = JSON.stringify(create.mock.calls[0]);
    expect(sent).not.toContain('Aisha');
    expect(out).toContain('Aisha had 2 tutor visits');
  });

  it('throws away a reword that changes a figure', async () => {
    reply = ['NAME_0 had 3 tutor visits.', '', ...PROMPTS].join('\n');
    await expect(aiReword(draft, ['Aisha'])).resolves.toBeNull();
  });

  it('throws away a reword that drops the parent prompts', async () => {
    reply = 'NAME_0 had 2 tutor visits, 2h 30m.';
    await expect(aiReword(draft, ['Aisha'])).resolves.toBeNull();
  });
});
