import { appName, appRoleName, groupPlainName, roleName } from './role-labels';

describe('role labels', () => {
  it('names an application and its roles in words', () => {
    expect(appName('skynotify')).toBe('Notify');
    expect(appName('core')).toBe('Yönetim');
    expect(roleName('event:manage')).toBe('Etkinlik yönetimi');
    expect(roleName('skynotify:mails:approve')).toBe('Onaylama');
    expect(appRoleName('skynotify', 'skynotify:mails:send')).toBe('Notify: Gönderme');
    expect(appRoleName('forms', 'skyforms:access')).toBe('Forms erişimi');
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
      title: 'Üyeler',
      detail: null,
    });
  });
});
