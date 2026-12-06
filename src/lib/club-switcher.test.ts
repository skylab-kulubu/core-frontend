import { accountCenterUrl, clubSwitcherLinks } from './club-switcher';

describe('clubSwitcherLinks', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('from admin lists Forms and Mail and never Place', () => {
    expect(clubSwitcherLinks('admin')).toEqual([
      {
        id: 'forms',
        label: 'Forms',
        href: 'https://forms.yildizskylab.com/admin',
      },
      {
        id: 'mail',
        label: 'Notify',
        href: 'https://notify.yildizskylab.com',
      },
    ]);
  });

  it('from forms lists Yönetim and Mail', () => {
    expect(clubSwitcherLinks('forms')).toEqual([
      {
        id: 'admin',
        label: 'Yönetim',
        href: 'https://admin.yildizskylab.com',
      },
      {
        id: 'mail',
        label: 'Notify',
        href: 'https://notify.yildizskylab.com',
      },
    ]);
  });

  it('from mail lists Yönetim and Forms', () => {
    expect(clubSwitcherLinks('mail')).toEqual([
      {
        id: 'admin',
        label: 'Yönetim',
        href: 'https://admin.yildizskylab.com',
      },
      {
        id: 'forms',
        label: 'Forms',
        href: 'https://forms.yildizskylab.com/admin',
      },
    ]);
  });

  it('defaults Mail when the public env is empty at build', () => {
    process.env.NEXT_PUBLIC_MAIL_URL = '';
    expect(clubSwitcherLinks('admin').find((link) => link.id === 'mail')?.href).toBe(
      'https://notify.yildizskylab.com',
    );
  });

  it('uses public origin env when set', () => {
    process.env.NEXT_PUBLIC_ADMIN_URL = 'https://admin.example.test';
    process.env.NEXT_PUBLIC_FORMS_ADMIN_URL = 'https://forms.example.test/admin';
    process.env.NEXT_PUBLIC_MAIL_URL = 'https://mail.example.test';

    expect(clubSwitcherLinks('admin')).toEqual([
      {
        id: 'forms',
        label: 'Forms',
        href: 'https://forms.example.test/admin',
      },
      {
        id: 'mail',
        label: 'Notify',
        href: 'https://mail.example.test',
      },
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
