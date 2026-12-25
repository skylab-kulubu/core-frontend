import type { ShellApp } from './api/shell';
import { launcherApps, shellAppsFrom } from './shell-apps';

const ADMIN: ShellApp = {
  id: 'admin',
  name: 'Yönetim',
  description: 'Kişiler ve etkinlikler',
  icon: 'shield-check',
  url: 'https://admin.yildizskylab.com',
};
const NOTIFY: ShellApp = {
  id: 'notify',
  name: 'Notify',
  description: 'E-posta ve bildirim gönderimi',
  icon: 'send',
  url: 'https://notify.yildizskylab.com',
};
const MAIL: ShellApp = {
  id: 'mail',
  name: 'Mail',
  description: 'Kulüp e-postası',
  icon: 'mail',
  url: 'https://mail.yildizskylab.com',
};
const ACCOUNT: ShellApp = {
  id: 'account',
  name: 'Hesap merkezi',
  description: 'Profil, giriş ve güvenlik',
  icon: 'circle-user',
  url: 'https://my.yildizskylab.com',
};

describe('shellAppsFrom', () => {
  it('reads core’s apps in their order', () => {
    expect(
      shellAppsFrom({
        apps: [ADMIN, MAIL, ACCOUNT],
        profilePicture: { url: 'https://cdn.yildizskylab.com/a/card.jpg' },
      }),
    ).toEqual([ADMIN, MAIL, ACCOUNT]);
  });

  it('is null for anything but an answer with an apps list', () => {
    for (const body of [undefined, null, '', 'apps', [], {}, { apps: null }, { apps: {} }]) {
      expect(shellAppsFrom(body)).toBeNull();
    }
  });

  it('keeps an empty list: core answered that the person opens none', () => {
    expect(shellAppsFrom({ apps: [], profilePicture: null })).toEqual([]);
  });

  it('reads the module of an app that has one, and keeps the app when the module is refused', () => {
    const entry = '/_mf/notify/sha-1b2c3d4/remoteEntry.js';
    const integrity = `sha384-${'A'.repeat(64)}`;
    const module_ = { prefix: '/notify', contract: 1, version: 'sha-1b2c3d4', entry, integrity };
    const read = (value: unknown) => shellAppsFrom({ apps: [{ ...NOTIFY, module: value }] });
    expect(read(module_)).toEqual([
      { ...NOTIFY, module: { id: 'notify', name: 'Notify', ...module_ } },
    ]);
    expect(read({ ...module_, entry: 'https://evil.example/x.js' })).toEqual([
      expect.objectContaining({
        id: 'notify',
        module: expect.objectContaining({ refused: 'entry' }),
      }),
    ]);
    expect(read(null)).toEqual([NOTIFY]);
  });

  it('leaves out an app without an id, a name or a web address, and a repeated id', () => {
    expect(
      shellAppsFrom({
        apps: [
          ADMIN,
          { ...MAIL, id: 'Mail!' },
          { ...MAIL, name: ' ' },
          { ...MAIL, url: 'javascript:alert(1)' },
          { ...MAIL, url: 'mail.yildizskylab.com' },
          { ...ADMIN, name: 'İkinci' },
          null,
          'notify',
          { id: 'notify', name: 'Notify', url: 'https://notify.yildizskylab.com' },
        ],
      }),
    ).toEqual([ADMIN, { id: 'notify', name: 'Notify', url: 'https://notify.yildizskylab.com' }]);
  });
});

describe('launcherApps', () => {
  it('without core’s list keeps the three consoles of before', () => {
    expect(launcherApps(null).map((app) => app.id)).toEqual(['admin', 'forms', 'notify']);
  });

  it('shows core’s list as it is when the panel is in it', () => {
    expect(launcherApps([ADMIN, NOTIFY, MAIL, ACCOUNT])).toEqual([ADMIN, NOTIFY, MAIL, ACCOUNT]);
  });

  it('adds the panel in its catalogue place when core left it out', () => {
    expect(launcherApps([NOTIFY, ACCOUNT]).map((app) => app.id)).toEqual([
      'admin',
      'notify',
      'account',
    ]);
    expect(launcherApps([]).map((app) => app.id)).toEqual(['admin']);
    expect(launcherApps([ACCOUNT, { ...MAIL, id: 'place' }]).map((app) => app.id)).toEqual([
      'admin',
      'account',
      'place',
    ]);
  });

  it('draws the added row as the panel’s own', () => {
    expect(launcherApps([ACCOUNT])[0]).toEqual(ADMIN);
  });
});
