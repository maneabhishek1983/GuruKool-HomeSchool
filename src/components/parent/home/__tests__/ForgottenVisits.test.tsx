import { render, screen } from '@testing-library/react';
import type { TimesheetEntry } from '@/services/timesheet.service';

jest.mock('@/lib/api-client', () => ({ apiFetch: jest.fn() }));

import { ForgottenVisits } from '../ForgottenVisits';

const visit = {
  id: 'v1',
  check_in_time: '2026-12-09T10:00:00Z',
  student_id: 'k1',
  teacher_id: 't1',
  status: 'checked_in',
} as unknown as TimesheetEntry;

describe('ForgottenVisits', () => {
  it('renders nothing when every visit was ended', () => {
    const { container } = render(
      <ForgottenVisits
        visits={[]}
        tutorName={() => 'Tess'}
        childName={() => 'Aisha'}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('asks when the tutor left, with an hour suggested', () => {
    render(
      <ForgottenVisits
        visits={[visit]}
        tutorName={() => 'Tess'}
        childName={() => 'Aisha'}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'A visit was never ended' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Tess with Aisha/)).toBeInTheDocument();
    expect(screen.getByText('This records 1h 0m.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'End the visit' })
    ).toBeInTheDocument();
  });
});
