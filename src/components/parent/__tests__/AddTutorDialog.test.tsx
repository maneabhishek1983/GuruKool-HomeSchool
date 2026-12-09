import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AddTutorDialog } from '../AddTutorDialog';

const apiFetch = jest.fn();
jest.mock('@/lib/api-client', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));

function fill() {
  fireEvent.change(screen.getByLabelText('Name'), {
    target: { value: 'Priya Patel' },
  });
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'Priya@Example.com ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Mathematics' }));
}

describe('AddTutorDialog', () => {
  beforeEach(() => apiFetch.mockReset());

  it('asks only for name, email and a subject, and says what is missing', () => {
    const onCreate = jest.fn();
    render(<AddTutorDialog onCreate={onCreate} onClose={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add tutor' }));
    expect(screen.getByText('Enter their name.')).toBeInTheDocument();
    expect(
      screen.getByText('Enter an email address like name@example.com.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Choose at least one subject.')
    ).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('shows why a save failed', async () => {
    const onCreate = jest
      .fn()
      .mockResolvedValue({
        ok: false,
        error: 'You have already added a tutor with this email.',
      });
    render(<AddTutorDialog onCreate={onCreate} onClose={jest.fn()} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Add tutor' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'already added a tutor with this email'
    );
  });

  it('after saving, offers the sign-in link with a WhatsApp button', async () => {
    const onCreate = jest.fn().mockResolvedValue({
      ok: true,
      teacher: { id: 't1', name: 'Priya Patel', hasAccount: false },
    });
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          invitationUrl: 'https://gk.test/accept-invitation?token=abc',
          expiresAt: '2026-12-16T12:00:00Z',
        },
      }),
    });
    render(<AddTutorDialog onCreate={onCreate} onClose={jest.fn()} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Add tutor' }));

    await waitFor(() =>
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Priya Patel',
          email: 'priya@example.com',
          subjects: ['Mathematics'],
        })
      )
    );
    expect(await screen.findByText('Priya Patel is added')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Create sign-in link' })
    );
    const wa = await screen.findByRole('link', { name: /WhatsApp/ });
    const href = wa.getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(href)).toContain(
      'https://gk.test/accept-invitation?token=abc'
    );
    expect(decodeURIComponent(href)).toContain('Hi Priya,');
  });

  it('tells the parent when the tutor already has an account', async () => {
    const onCreate = jest.fn().mockResolvedValue({
      ok: true,
      teacher: { id: 't2', name: 'Sam Lee', hasAccount: true },
    });
    render(<AddTutorDialog onCreate={onCreate} onClose={jest.fn()} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Add tutor' }));
    expect(await screen.findByText(/already use GuruKool/)).toBeInTheDocument();
  });
});
