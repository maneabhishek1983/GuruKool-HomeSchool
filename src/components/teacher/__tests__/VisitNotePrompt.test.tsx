import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const apiFetch = jest.fn();
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));

import { VisitNotePrompt } from '../VisitNotePrompt';

const json = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) });

const visit = {
  id: 'v-1',
  studentName: 'Aisha',
  startedAt: new Date(Date.now() - 2 * 3600e3).toISOString(),
  endedAt: new Date(Date.now() - 3600e3).toISOString(),
  minutes: 60,
  note: null,
  noteUpdatedAt: null,
};

describe('VisitNotePrompt', () => {
  beforeEach(() => apiFetch.mockReset());

  it('stays hidden when there are no recent visits', async () => {
    apiFetch.mockReturnValueOnce(
      json({ maxLength: 1000, windowHours: 48, visits: [] })
    );
    const { container } = render(<VisitNotePrompt />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('saves a note and shows it to the tutor', async () => {
    apiFetch
      .mockReturnValueOnce(
        json({ maxLength: 1000, windowHours: 48, visits: [visit] })
      )
      .mockReturnValueOnce(
        json({ success: true, note: 'Fractions', noteUpdatedAt: 'x' })
      );
    render(<VisitNotePrompt />);
    const box = await screen.findByRole('textbox');
    fireEvent.change(box, { target: { value: 'Fractions' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Fractions')).toBeInTheDocument();
    expect(
      await screen.findByText('Saved. The family can see it.')
    ).toBeInTheDocument();
    expect(apiFetch).toHaveBeenLastCalledWith(
      '/api/teacher-sessions/v-1/note',
      expect.objectContaining({ method: 'PUT' })
    );
  });

  it('shows the server’s reason when saving fails', async () => {
    apiFetch
      .mockReturnValueOnce(
        json({ maxLength: 1000, windowHours: 48, visits: [visit] })
      )
      .mockReturnValueOnce(
        json(
          { error: 'Notes can only be added within 48 hours of the visit.' },
          false
        )
      );
    render(<VisitNotePrompt />);
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: 'Late' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('48 hours');
  });
});
