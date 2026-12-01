import type { ReactNode } from 'react';
import { EventSettingsTabs } from '@/components/scheduling/settings/EventSettingsTabs';

/** Ayarlar: the event's own settings, one page per tab under one menu item. */
export default function EventSettingsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <EventSettingsTabs />
      {children}
    </>
  );
}
