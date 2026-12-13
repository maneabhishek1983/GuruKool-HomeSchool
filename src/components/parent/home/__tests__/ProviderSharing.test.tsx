import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const apiFetch = jest.fn();
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));

import { ProviderSharing } from '../ProviderSharing';

const ok = (body: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(body) });

const withRequest = {
  children: [
    { id: 'k1', name: 'Aisha' },
    { id: 'k2', name: 'Bilal' },
  ],
  requests: [{ id: 'r1', providerName: 'Bright Tutors', requestedAt: '' }],
  sharing: [],
};

describe('ProviderSharing', () => {
  beforeEach(() => apiFetch.mockReset());

  it('is hidden when no provider has asked', async () => {
    apiFetch.mockReturnValueOnce(
      ok({ children: [], requests: [], sharing: [] })
    );
    const { container } = render(<ProviderSharing />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shares only the children the parent ticks', async () => {
    apiFetch
      .mockReturnValueOnce(ok(withRequest))
      .mockReturnValueOnce(ok({ success: true }))
      .mockReturnValueOnce(
        ok({
          ...withRequest,
          requests: [],
          sharing: [
            {
              id: 'l1',
              providerName: 'Bright Tutors',
              childName: 'Aisha',
              since: '',
            },
          ],
        })
      );
    render(<ProviderSharing />);
    expect(
      await screen.findByText(/Bright Tutors asks to see/)
    ).toBeInTheDocument();
    const share = screen.getByRole('button', { name: /^Share/ });
    expect(share).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Aisha'));
    fireEvent.click(screen.getByRole('button', { name: 'Share 1' }));
    await screen.findByText('Stop sharing');
    const [, init] = apiFetch.mock.calls[1] as [string, { body: string }];
    expect(JSON.parse(init.body)).toEqual({
      action: 'accept',
      requestId: 'r1',
      studentIds: ['k1'],
    });
  });
});
