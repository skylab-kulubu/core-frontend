import { mailOrigin } from './event-mail';

export type ClubConsole = 'admin' | 'forms' | 'mail';

export type ClubSwitcherLink = {
  id: ClubConsole;
  label: string;
  href: string;
};

function clubConsoles(): ClubSwitcherLink[] {
  return [
    {
      id: 'admin',
      label: 'Yönetim',
      href: process.env.NEXT_PUBLIC_ADMIN_URL ?? 'https://admin.yildizskylab.com',
    },
    {
      id: 'forms',
      label: 'Forms',
      href: process.env.NEXT_PUBLIC_FORMS_ADMIN_URL ?? 'https://forms.yildizskylab.com/admin',
    },
    {
      id: 'mail',
      label: 'Notify',
      href: mailOrigin(),
    },
  ];
}

/** Every club console, this one included, for the switcher in the sidebar brand. */
export function clubConsoleLinks(): ClubSwitcherLink[] {
  return clubConsoles();
}

export function clubSwitcherLinks(current: ClubConsole): ClubSwitcherLink[] {
  return clubConsoles().filter((app) => app.id !== current);
}

/**
 * The account center, where a person edits their own profile and sign-in; null where there is
 * none. The image is built with NEXT_PUBLIC_ACCOUNT_URL (production: my.yildizskylab.com); the
 * sandbox image is built with it empty, since the sandbox has no account center of its own and
 * production's signs in against the production realm. A local run without the variable links
 * to production's.
 */
export function accountCenterUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_ACCOUNT_URL;
  if (configured === undefined) return 'https://my.yildizskylab.com';
  return configured.trim() || null;
}
