import { render, screen } from '@testing-library/react';

const apiFetch = jest.fn();
const USER = { id: 'u1', role: 'parent', name: 'Owner' };
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));
jest.mock('@/lib/authContext', () => ({
  useAuthContext: () => ({ user: USER, isLoading: false }),
}));
jest.mock('@/components/brand/BrandLogo', () => ({
  Wordmark: () => <span>GuruKool</span>,
}));

import ProviderPage from '../page';

const ok = (body: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

describe('/provider', () => {
  beforeEach(() => apiFetch.mockReset());

  it('says so when the account is not a provider', async () => {
    apiFetch.mockImplementation(() => ok({ memberships: [], provider: null }));
    render(<ProviderPage />);
    expect(
      await screen.findByText(/isn’t linked to a provider/)
    ).toBeInTheDocument();
  });

  it('lists shared children with a link to each report', async () => {
    apiFetch.mockImplementation(() =>
      ok({
        memberships: [
          { providerId: 'p1', providerName: 'Bright Tutors', role: 'owner' },
        ],
        provider: { id: 'p1', name: 'Bright Tutors', role: 'owner' },
        month: '2026-12',
        children: [
          {
            studentId: 'k1',
            name: 'Aisha',
            sharedSince: '2026-12-01T00:00:00Z',
            visits: 4,
            minutes: 300,
            openVisits: 0,
            withoutNote: 1,
            lastVisit: '2026-12-11T13:00:00Z',
          },
        ],
        requests: [
          {
            id: 'r1',
            parentEmail: 'dad@x.test',
            requestedAt: '2026-12-12T10:00:00Z',
          },
        ],
        members: [{ email: 'boss@p.test', role: 'owner', signedIn: true }],
      })
    );
    render(<ProviderPage />);
    expect(
      await screen.findByRole('heading', { name: 'Bright Tutors' })
    ).toBeInTheDocument();
    expect(screen.getByText('Aisha')).toBeInTheDocument();
    expect(screen.getByText('1 without a note')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Monthly report/ })
    ).toHaveAttribute(
      'href',
      '/reports/evidence?provider=p1&child=k1&month=2026-12'
    );
    expect(screen.getByText('dad@x.test')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Staff' })).toBeInTheDocument();
  });
});
