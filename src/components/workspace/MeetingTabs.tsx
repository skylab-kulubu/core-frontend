'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useState } from 'react';
import { workspacesApi } from '@/lib/api/workspaces';
import { minutesAbsence, minutesHref } from '@/lib/team-minutes';
import { meetingHref } from '@/lib/team-workspace';

/** A meeting's two parts: the meeting with its attendance, and its minutes. */
export function MeetingTabs({
  teamId,
  meetingId,
  active,
}: {
  teamId: string;
  meetingId: string;
  active: 'meeting' | 'minutes';
}) {
  const meeting = meetingHref(teamId, meetingId);
  const minutes = minutesHref(teamId, meetingId);
  return (
    <TabsNav
      aria-label="Toplantının bölümleri"
      items={[
        { href: meeting, label: 'Toplantı' },
        { href: minutes, label: 'Tutanak' },
      ]}
      activeHref={active === 'minutes' ? minutes : meeting}
    />
  );
}

/**
 * Whether this core keeps minutes: false until it says so, and with a core without the route (a
 * plain 404). Minutes not published yet, or a read that failed, still say it does.
 */
export function useHasMinutes(teamId: string, meetingId: string): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!teamId) return;
    let live = true;
    workspacesApi
      .getMinutes(teamId, meetingId)
      .then(() => live && setHas(true))
      .catch((cause) => live && setHas(minutesAbsence(cause) !== 'off'));
    return () => {
      live = false;
    };
  }, [teamId, meetingId]);
  return has;
}
