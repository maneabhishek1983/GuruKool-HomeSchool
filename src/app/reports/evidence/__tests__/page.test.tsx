import { render, screen, waitFor } from '@testing-library/react';
import { buildEvidenceReport } from '@/lib/evidence/report';
import Page from '../page';

const apiFetch = jest.fn();
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('child=kid-1&month=2026-12'),
}));
jest.mock('@/components/brand/BrandLogo', () => ({
  Wordmark: () => <span>GuruKool</span>,
}));

const report = buildEvidenceReport({
  child: { id: 'kid-1', name: 'Amir Khan' },
  month: '2026-12',
  now: new Date('2026-12-13T12:00:00Z'),
  plannedHoursPerWeek: 5,
  visits: [
    {
      id: 'v1',
      tutor: 'Ms Patel',
      startedAt: '2026-12-09T13:03:00Z',
      endedAt: '2026-12-09T14:24:00Z',
      minutes: 81,
      method: 'handshake',
      parentResponse: 'agree',
      midCheck: 'passed',
    },
    {
      id: 'v2',
      tutor: 'Ms Patel',
      startedAt: '2026-12-08T10:00:00Z',
      endedAt: '2026-12-08T10:01:00Z',
      minutes: 1,
      method: 'face_recognition',
    },
  ],
  notes: [
    {
      date: '2026-12-09',
      title: 'Maths',
      activities: ['Fractions'],
      notes: null,
    },
  ],
});

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

describe('Monthly visit report page', () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('studentId')
          ? ok({ report })
          : ok({ children: [{ id: 'kid-1', name: 'Amir Khan' }] })
      )
    );
  });

  it('shows the report with totals, weekly comparison, flags and notes', async () => {
    render(<Page />);
    expect(
      await screen.findByRole('heading', { name: 'Amir Khan' })
    ).toBeInTheDocument();
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(
      screen.getByText('Planned and delivered, week by week')
    ).toBeInTheDocument();
    expect(screen.getByText(/lasted under 2 minutes/)).toBeInTheDocument();
    expect(screen.getByText('Agreed by parent')).toBeInTheDocument();
    expect(
      screen.getByText('Lesson notes for the day: Maths – Fractions')
    ).toBeInTheDocument();
    expect(screen.getByText('Mid-visit check: Passed')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Print or save PDF/ })
    ).toBeEnabled();
  });

  it('asks a signed-out visitor to sign in', async () => {
    apiFetch.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
    });
    render(<Page />);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Sign in to see this report'
      )
    );
  });
});

describe('Parent update and council viewer', () => {
  it('shows the parent update read-only to a council, with a notice', async () => {
    apiFetch.mockReset();
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('studentId')
          ? ok({
              report,
              term: 'Autumn 2026',
              parentUpdate: {
                term: 'Autumn 2026',
                body: 'Fractions and reading every day.',
                updatedAt: '2026-12-10T10:00:00Z',
              },
              canWriteUpdate: false,
              viewer: { kind: 'council', name: 'Reading Borough Council' },
            })
          : ok({ children: [{ id: 'kid-1', name: 'Amir Khan' }] })
      )
    );
    render(<Page />);
    expect(
      await screen.findByText('Fractions and reading every day.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Parent’s update, Autumn 2026' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/viewing this as Reading Borough Council/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Change' })
    ).not.toBeInTheDocument();
  });

  it('lets the parent write the update', async () => {
    apiFetch.mockReset();
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('studentId')
          ? ok({
              report,
              term: 'Autumn 2026',
              parentUpdate: null,
              canWriteUpdate: true,
              viewer: null,
            })
          : ok({ children: [{ id: 'kid-1', name: 'Amir Khan' }] })
      )
    );
    render(<Page />);
    expect(
      await screen.findByLabelText(/In your own words/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save update' })
    ).toBeInTheDocument();
  });
});
