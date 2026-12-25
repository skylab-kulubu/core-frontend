import pairs from './__fixtures__/app-role-pairs.json';
import { appName, appRoleName, groupPlainName, roleMatches, roleName } from './role-labels';

describe('role labels', () => {
  it('names an application and its roles in words', () => {
    expect(appName('skynotify')).toBe('Notify');
    expect(appName('skymail')).toBe('SkyMail');
    expect(appName('core')).toBe('Yönetim');
    expect(roleName('event:manage')).toBe('Etkinlik yönetimi');
    expect(roleName('skynotify:mails:approve')).toBe('Onaylama');
    expect(appRoleName('skynotify', 'skynotify:mails:send')).toBe('Notify: Gönderme');
    expect(appRoleName('skymail', 'skymail:manage')).toBe('SkyMail: Ekip kutusu (info@)');
    expect(appRoleName('forms', 'skyforms:access')).toBe('Forms erişimi');
    expect(roleName('skymail:addresses')).toBe('Kulüp adresi yönetimi');
    expect(roleName('skynotify:audit:read')).toBe('Maskeli içeriği açanları görme');
    expect(roleName('skynotify:suppressions:manage')).toBe('Engellenen adres yönetimi');
    expect(roleName('skynotify:unsubscribes:reactivate')).toBe('Abonelik çıkışını geri alma');
  });

  it('names every client and role the panel assigns, a role group carries or core defines', () => {
    const all = [...pairs.apps, ...pairs.roleGroups, ...pairs.coreRoles].flatMap(
      ({ client, roles }) => roles.map((role) => ({ client, role })),
    );
    const unnamed = all.filter(
      ({ client, role }) => appName(client) === client || roleName(role, client) === role,
    );
    expect(unnamed).toEqual([]);
  });

  it('names a role by its client when the key alone says nothing', () => {
    expect(roleName('admin', 'skycloud')).toBe('Yönetici');
    expect(roleName('admin')).toBe('admin');
    expect(appRoleName('cloudflare-zero-trust', 'cloudflare:zero-trust:access')).toBe(
      'Cloudflare Access: Kulüp araçlarına erişim',
    );
  });

  it('finds a role by its name as well as its key', () => {
    expect(roleMatches('onayla', 'skynotify', 'skynotify:mails:approve')).toBe(true);
    expect(roleMatches('notify', 'skynotify', 'skynotify:mails:approve')).toBe(true);
    expect(roleMatches('mails:approve', 'skynotify', 'skynotify:mails:approve')).toBe(true);
    expect(roleMatches('forms', 'skynotify', 'skynotify:mails:approve')).toBe(false);
    expect(roleMatches('  ', 'skynotify', 'skynotify:mails:approve')).toBe(true);
  });

  it('keeps an unknown key as it is, so nothing is hidden', () => {
    expect(appName('new-client')).toBe('new-client');
    expect(roleName('new:role')).toBe('new:role');
  });
});

describe('groupPlainName', () => {
  it("names a Team's Leader group by the Team", () => {
    const group = { name: 'LIDERLER', path: '/UYELER/ORGANIZASYON/GECEKODU/LIDERLER' };
    expect(groupPlainName(group)).toEqual({ title: 'GECEKODU', detail: 'Lider' });
    expect(
      groupPlainName({ name: 'KOORDINATORLER', path: '/UYELER/ARGE/WEBLAB/KOORDINATORLER' }),
    ).toEqual({ title: 'WEBLAB', detail: 'Koordinatör' });
  });

  it('names a Team by its Turkish display name, else its code', () => {
    expect(
      groupPlainName({
        name: 'GECEKODU',
        path: '/UYELER/ORGANIZASYON/GECEKODU',
        attributes: { display_name_tr: 'GeceKodu' },
      }),
    ).toEqual({ title: 'GeceKodu', detail: null });
    expect(groupPlainName({ name: 'YK', path: '/UYELER/YK' })).toEqual({
      title: 'YK',
      detail: null,
    });
  });

  it('marks a role group and names the roots in words', () => {
    expect(groupPlainName({ name: 'NOTIFY-GONDEREN', path: '/ROLLER/NOTIFY-GONDEREN' })).toEqual({
      title: 'NOTIFY-GONDEREN',
      detail: 'Rol grubu',
    });
    expect(groupPlainName({ name: 'UYELER', path: '/UYELER' })).toEqual({
      title: 'Kayıtlı kişiler',
      detail: null,
    });
  });
});
