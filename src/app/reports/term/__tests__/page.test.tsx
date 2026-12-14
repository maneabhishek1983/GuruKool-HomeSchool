import { render, screen } from '@testing-library/react';
import { buildTermSummary } from '@/lib/evidence/term';
import Page from '../page';

const apiFetch = jest.fn();
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('child=kid-1&term=Autumn%202026'),
}));
jest.mock('@/components/brand/BrandLogo', () => ({
  Wordmark: () => <span>GuruKool</span>,
}));

const summary = buildTermSummary({
  child: { id: 'kid-1', name: 'Amir Khan' },
  term: 'Autumn 2026',
  now: new Date('2026-12-13T12:00:00Z'),
  visits: [
    {
      id: 'v1',
      tutor: 'Ms Patel',
      startedAt: '2026-10-06T13:00:00Z',
      endedAt: '2026-10-06T14:30:00Z',
      minutes: 90,
      method: 'qr_code',
    },
  ],
  notes: [{ date: '2026-10-06', title: 'Maths', activities: [], notes: null }],
});

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  json: async () => body,
});
const all = {
  tutors: true,
  verification: true,
  tutorNotes: true,
  lessonNotes: true,
  parentUpdate: true,
  download: true,
};

describe('Term summary page', () => {
  it('shows hours by month, tutor, subjects and the parent update', async () => {
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url.startsWith('/api/reports/term')
          ? ok({
              summary,
              parentUpdate: { body: 'Reading every day.', updatedAt: '' },
              shared: all,
              viewer: null,
            })
          : ok({ children: [{ id: 'kid-1', name: 'Amir Khan' }] })
      )
    );
    render(<Page />);
    expect(
      await screen.findByRole('heading', { name: 'Amir Khan' })
    ).toBeInTheDocument();
    expect(screen.getByText('Autumn 2026, so far')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'October' })).toHaveAttribute(
      'href',
      '/reports/evidence?child=kid-1&month=2026-10'
    );
    expect(
      screen.getByRole('heading', { name: 'By tutor' })
    ).toBeInTheDocument();
    expect(screen.getByText('Maths')).toBeInTheDocument();
    expect(screen.getByText('Reading every day.')).toBeInTheDocument();
  });

  it('leaves out what the family did not share', async () => {
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url.startsWith('/api/reports/term')
          ? ok({
              summary: { ...summary, byTutor: [], subjects: [] },
              parentUpdate: null,
              shared: { ...all, tutors: false, lessonNotes: false },
              viewer: { kind: 'council', name: 'Reading Borough Council' },
            })
          : ok({ children: [{ id: 'kid-1', name: 'Amir Khan' }] })
      )
    );
    render(<Page />);
    expect(
      await screen.findByText(/viewing this as Reading Borough Council/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'By tutor' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Maths')).not.toBeInTheDocument();
  });
});
