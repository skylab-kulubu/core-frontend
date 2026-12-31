/** @jest-environment ./src/test/setup/berlin-environment.ts */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { SeasonWheelCard } from '@/components/dashboard/SeasonWheelCard';
import { seasonWheel } from '@/lib/dashboard/season';

it('says an Event’s day as Istanbul has it, in a browser abroad', () => {
  const season = {
    name: '2026-2027',
    startDate: '2026-09-27T21:00:00Z',
    endDate: '2027-05-31T20:59:00Z',
  };
  // 15 November 00:30 in Istanbul, still 14 November in Berlin
  const event = { id: 'e1', name: 'Gece Kodu', ownerTeam: 'AIRLAB' };
  const wheel = seasonWheel(
    season,
    [{ ...event, startDate: '2026-11-14T21:30:00Z' }],
    new Date('2026-10-01T09:00:00Z'),
  );
  render(<SeasonWheelCard season={season} wheel={wheel} />);
  expect(screen.getByLabelText('Gece Kodu, AIRLAB, 15 Kasım')).toBeInTheDocument();
});
