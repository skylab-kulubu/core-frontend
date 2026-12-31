/** @jest-environment ./src/test/setup/berlin-environment.ts */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { EventCalendar } from '@/components/scheduling/EventCalendar';

afterEach(() => jest.useRealTimers());

it('opens on the club’s today in a browser abroad, on the day its Event is drawn', () => {
  // 1 January 01:30 in Istanbul, still 31 December in Berlin
  jest.useFakeTimers({ now: new Date('2026-12-31T22:30:00Z') });
  expect(new Date().getDate()).toBe(31);
  const event = { id: 'e1', name: 'Yılbaşı', startDate: '2026-12-31T22:00:00Z', active: true };
  render(<EventCalendar events={[event as never]} onOpen={jest.fn()} />);
  expect(screen.getByRole('heading', { name: 'Ocak 2027' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Bugün' })).toBeDisabled();
  const today = screen.getByRole('button', { name: '1 Ocak Cuma' });
  expect(today).toHaveAttribute('data-today', 'true');
  expect(today).toBeEnabled();
});
