import type { EventFormState } from '@/components/scheduling/EventEditor';

/**
 * What a new Event is asked for: its name, Owner team, start, end and place
 * (Yusuf, 01.12). Registration, tickets, the door, mails, certificates, the
 * look and the season are set on the Event's own pages once it is created.
 *
 * `restored` is the kept draft (an older one may hold every field of the
 * long form); only these fields are taken from it, so the save sends nothing
 * the page does not show. The place's address and point come along when a
 * place was chosen from the list; the reserved id and a form made in
 * Skyforms for this Event (the `formUrl` return) are kept too.
 */
export function newEventForm(restored: EventFormState, empty: EventFormState): EventFormState {
  return {
    ...empty,
    name: restored.name,
    ownerTeam: restored.ownerTeam,
    startDate: restored.startDate,
    endDate: restored.endDate,
    location: restored.location,
    locationAddress: restored.locationAddress,
    locationLat: restored.locationLat,
    locationLng: restored.locationLng,
    formSlots: restored.formSlots,
    formUrl: restored.formUrl,
    formAlias: restored.formAlias,
    extraFormUrls: restored.extraFormUrls,
    feedbackSlot: restored.feedbackSlot,
    reservedId: restored.reservedId,
  };
}
