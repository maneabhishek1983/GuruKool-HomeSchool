import { fireEvent, render, screen } from '@testing-library/react';
import AcceptInvitationPage from '../page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams('token=abc123'),
}));

describe('Accept invitation page', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          email: 'tutor@example.com',
          expiresAt: '2026-12-17T11:27:53Z',
        },
      }),
    }) as unknown as typeof fetch;
  });

  it('shows the password in a visible colour and can reveal it', async () => {
    render(<AcceptInvitationPage />);
    const input = await screen.findByLabelText('Create password');
    expect(input).toHaveClass('text-neutral-900', 'bg-white');
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.change(input, { target: { value: 'Secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Type it again')).toHaveAttribute(
      'type',
      'text'
    );
  });

  it('shows the expiry as a UK date and links the terms', async () => {
    render(<AcceptInvitationPage />);
    expect(await screen.findByText(/17\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'terms' })).toHaveAttribute(
      'href',
      '/terms'
    );
  });
});
