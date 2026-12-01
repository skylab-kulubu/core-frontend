import {
  eventParticipantsViewHref,
  PARTICIPANT_VIEW_SLUGS,
  participantViewFromSlug,
} from '@/lib/participant-views';

describe('Katılımcılar views in the address', () => {
  it('names each view by a slug and reads it back', () => {
    for (const [view, slug] of Object.entries(PARTICIPANT_VIEW_SLUGS)) {
      expect(participantViewFromSlug(slug)).toBe(view);
    }
    expect(participantViewFromSlug('yok')).toBeNull();
    expect(participantViewFromSlug(null)).toBeNull();
  });

  it('links the list on a view, the plain list for Tümü', () => {
    expect(eventParticipantsViewHref('e1', 'checked-in')).toBe(
      '/events/e1/participants?gorunum=girdi',
    );
    expect(eventParticipantsViewHref('e1', 'unsent')).toBe(
      '/events/e1/participants?gorunum=bilet-gitmedi',
    );
    expect(eventParticipantsViewHref('e1', 'all')).toBe('/events/e1/participants');
  });
});
