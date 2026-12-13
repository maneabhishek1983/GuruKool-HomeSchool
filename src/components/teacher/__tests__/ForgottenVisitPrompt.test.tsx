import { render, screen, waitFor } from '@testing-library/react';

const apiFetch = jest.fn();
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));

import { ForgottenVisitPrompt } from '../ForgottenVisitPrompt';

const ok = (body: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(body) });

describe('ForgottenVisitPrompt', () => {
  beforeEach(() => apiFetch.mockReset());

  it('stays hidden during a current visit', async () => {
    apiFetch.mockReturnValue(
      ok({
        activeSession: {
          id: 's1',
          check_in_time: new Date(Date.now() - 3600e3).toISOString(),
          student_name: 'Aisha',
        },
      })
    );
    const { container } = render(<ForgottenVisitPrompt />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('asks when the tutor left a visit open for days', async () => {
    apiFetch.mockReturnValue(
      ok({
        activeSession: {
          id: 's1',
          check_in_time: new Date(Date.now() - 80 * 3600e3).toISOString(),
          student_name: 'Aisha',
        },
      })
    );
    render(<ForgottenVisitPrompt />);
    expect(
      await screen.findByText('You didn’t check out of a visit')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('When did you leave?')).toBeInTheDocument();
    expect(screen.getByText(/This records 1h 0m/)).toBeInTheDocument();
  });
});
