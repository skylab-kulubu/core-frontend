import { render, screen } from '@testing-library/react';
import React from 'react';
import { EventListPanel } from '@/components/scheduling/EventListPanel';
import type { CoreEvent } from '@/lib/api/events';

// A draft without a cover: the panel names what it lacks
const event = {
  id: 'e1',
  name: 'Eski Kodu',
  description: '',
  location: 'YTÜ',
  ownerTeam: 'GECEKODU',
  capacity: 0,
  active: false,
  ranked: false,
  status: 'draft',
  startDate: '2020-10-01T10:00:00+03:00',
  createdAt: '',
  updatedAt: '',
} as CoreEvent;

describe('EventListPanel', () => {
  it('leads to the Event’s pages', () => {
    render(<EventListPanel event={event} canEdit />);
    expect(screen.getByRole('link', { name: 'Katılımcılar' })).toHaveAttribute(
      'href',
      expect.stringContaining('/events/e1'),
    );
    expect(screen.getByRole('link', { name: 'Ayarlar' })).toBeInTheDocument();
    expect(screen.getByText('Eksikler')).toBeInTheDocument();
  });

  it('names the missing way to register, gone with an external registration link', () => {
    const { rerender } = render(<EventListPanel event={event} canEdit />);
    expect(screen.getByText('Kayıt yolu')).toBeInTheDocument();
    rerender(
      <EventListPanel
        event={{ ...event, externalRegistrationUrl: 'https://forms.office.com/r/x' }}
        canEdit
      />,
    );
    expect(screen.getByText('Eksikler')).toBeInTheDocument();
    expect(screen.queryByText('Kayıt yolu')).not.toBeInTheDocument();
  });

  it('links nowhere for an archived Event: its pages answer 404', () => {
    render(<EventListPanel event={event} canEdit archived />);
    expect(screen.getByText('YTÜ')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByText('Eksikler')).not.toBeInTheDocument();
  });
});
