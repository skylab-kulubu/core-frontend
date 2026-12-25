import { accountCenterUrl, clubConsoleLinks } from './club-switcher';

describe('clubConsoleLinks', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('lists Yönetim, Forms and Notify, as core names them, and never Place', () => {
    expect(clubConsoleLinks()).toEqual([
      {
        id: 'admin',
        name: 'Yönetim',
        description: 'Kişiler ve etkinlikler',
        icon: 'shield-check',
        url: 'https://admin.yildizskylab.com',
      },
      {
        id: 'forms',
        name: 'Forms',
        description: 'Formlar ve başvurular',
        icon: 'clipboard-list',
        url: 'https://forms.yildizskylab.com/admin',
      },
      {
        id: 'notify',
        name: 'Notify',
        description: 'E-posta ve bildirim gönderimi',
        icon: 'send',
        url: 'https://notify.yildizskylab.com',
      },
    ]);
  });

  it('defaults Notify when the public env is empty at build', () => {
    process.env.NEXT_PUBLIC_MAIL_URL = '';
    expect(clubConsoleLinks().find((link) => link.id === 'notify')?.url).toBe(
      'https://notify.yildizskylab.com',
    );
  });

  it('uses public origin env when set', () => {
    process.env.NEXT_PUBLIC_ADMIN_URL = 'https://admin.example.test';
    process.env.NEXT_PUBLIC_FORMS_ADMIN_URL = 'https://forms.example.test/admin';
    process.env.NEXT_PUBLIC_MAIL_URL = 'https://mail.example.test';

    expect(clubConsoleLinks().map((link) => [link.id, link.url])).toEqual([
      ['admin', 'https://admin.example.test'],
      ['forms', 'https://forms.example.test/admin'],
      ['notify', 'https://mail.example.test'],
    ]);
  });
});

describe('accountCenterUrl', () => {
  const saved = process.env.NEXT_PUBLIC_ACCOUNT_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    else process.env.NEXT_PUBLIC_ACCOUNT_URL = saved;
  });

  it('is the build’s address, production’s for a local run, none for the sandbox image', () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = 'https://my.yildizskylab.com';
    expect(accountCenterUrl()).toBe('https://my.yildizskylab.com');
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    expect(accountCenterUrl()).toBe('https://my.yildizskylab.com');
    // The sandbox image is built with it empty: no link to production's account center
    process.env.NEXT_PUBLIC_ACCOUNT_URL = '';
    expect(accountCenterUrl()).toBeNull();
  });
});
