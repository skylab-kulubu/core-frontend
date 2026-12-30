'use client';

import { Button, ForbiddenScenePage } from '@skylab-kulubu/skylcn-ui';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { performClientLogout } from '@/lib/auth/client-logout';
import { displayPersonName } from '@/lib/chrome-role';
import { accountCenterUrl } from '@/lib/club-switcher';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';
import type { UserDto } from '@/types/api';

/** Null in the sandbox image, which has no account center of its own (club-switcher.ts). */
const accountUrl = accountCenterUrl();

/**
 * Where the panel opens for someone it gives no page (K9-B): one answer in place of an
 * empty Özet, as Notify's "Erişimin yok" (the 403 scene's B, a locked door and a chat with
 * the team lead). Someone added to an event a moment ago may not have Etkinlikler in the menu
 * yet (lib/managed-events keeps core's answer five minutes); its link opens it, so the words send
 * them there before the team lead. The other consoles are in the sidebar's switcher.
 */
export function NoPanelAccess({ user }: { user: UserDto | null }) {
  // The trail and the tab say what the page is, not Özet
  useChromeCrumbName('/dashboard', 'Erişim yok');
  const name = user ? displayPersonName(user.firstName, user.lastName, user.username) : null;
  return (
    <ForbiddenScenePage
      as="div"
      variant="B"
      code={null}
      title="Panelde senin için bir sayfa yok"
      description={
        <>
          {name ? (
            <>
              <strong className="text-foreground font-medium">{name}</strong> olarak giriş
              yaptın.{' '}
            </>
          ) : null}
          Bir etkinliğe eklendiysen bağlantısını kullan. Yetki için ekip liderine yaz.
        </>
      }
    >
      {accountUrl ? (
        <Button className={BUTTON_TEXT} variant="primary" render={<a href={accountUrl} />}>
          Hesap merkezi
        </Button>
      ) : null}
      <Button className={BUTTON_TEXT} variant="ghost" onClick={() => void performClientLogout()}>
        Çıkış yap
      </Button>
    </ForbiddenScenePage>
  );
}
