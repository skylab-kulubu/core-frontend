'use client';

import { Button, ForbiddenScenePage } from '@skylab-kulubu/skylcn-ui';
import { performClientLogout } from '@/lib/auth/client-logout';
import { displayPersonName } from '@/lib/chrome-role';
import { accountCenterUrl } from '@/lib/club-switcher';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';
import type { UserDto } from '@/types/api';

/**
 * Where the panel opens for someone it gives no page (K9-B): one answer in place of an
 * empty Özet, as Notify's "Erişimin yok" (the 403 scene's B, a locked door and a chat with
 * the team lead). The other consoles are in the sidebar's switcher.
 */
export function NoPanelAccess({ user }: { user: UserDto | null }) {
  const name = user ? displayPersonName(user.firstName, user.lastName, user.username) : null;
  return (
    <ForbiddenScenePage
      as="div"
      variant="B"
      code={null}
      title="Bu panelde yetkin yok"
      description={
        <>
          {name ? (
            <>
              <strong className="text-foreground font-medium">{name}</strong> olarak giriş
              yaptın.{' '}
            </>
          ) : null}
          Yetki için ekip liderine ya da yöneticiye yaz.
        </>
      }
    >
      <Button className={BUTTON_TEXT} variant="primary" render={<a href={accountCenterUrl()} />}>
        Hesap merkezi
      </Button>
      <Button className={BUTTON_TEXT} variant="ghost" onClick={() => void performClientLogout()}>
        Çıkış yap
      </Button>
    </ForbiddenScenePage>
  );
}
