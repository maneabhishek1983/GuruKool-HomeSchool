import { render, screen } from '@testing-library/react';
import { VisitTimeline } from '../VisitTimeline';

const now = Date.now();
const iso = (minsAgo: number) => new Date(now - minsAgo * 60000).toISOString();

describe('VisitTimeline', () => {
  it('pins open visits, flags short ones and links to all visits when compact', () => {
    render(
      <VisitTimeline
        compact
        visits={[
          {
            id: 'a',
            tutor: 'Ms Patel',
            child: 'Amir',
            startedAt: iso(30),
            endedAt: null,
            minutes: null,
            method: 'handshake',
          },
          {
            id: 'b',
            tutor: 'Ms Patel',
            child: 'Amir',
            startedAt: iso(120),
            endedAt: iso(119),
            minutes: 1,
            method: 'face_recognition',
          },
          {
            id: 'c',
            tutor: 'Mr Lee',
            child: 'Sara',
            startedAt: iso(3 * 24 * 60),
            endedAt: iso(3 * 24 * 60 - 50),
            minutes: 50,
            method: 'qr_code',
          },
          {
            id: 'd',
            tutor: 'Mr Lee',
            child: 'Sara',
            startedAt: iso(6 * 24 * 60),
            endedAt: iso(6 * 24 * 60 - 40),
            minutes: 40,
            method: 'qr_code',
          },
        ]}
      />
    );
    expect(screen.getByText('Happening now')).toBeInTheDocument();
    expect(screen.getByText('Under 2 min')).toBeInTheDocument();
    expect(screen.getByText('Visit code')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'All visits' })
    ).toBeInTheDocument();
  });

  it('says when there are no visits', () => {
    render(<VisitTimeline visits={[]} />);
    expect(screen.getByText('No visits recorded yet.')).toBeInTheDocument();
  });
});
