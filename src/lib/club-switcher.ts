import type { ShellApp } from './api/shell';
import { mailOrigin } from './event-mail';

/**
 * The club consoles the switcher lists while core's launcher (GET /v1/users/me/shell) has not
 * answered, and when it cannot be read: the three it listed for everyone before core knew who
 * opens what. Shaped as core's apps, so the sidebar draws both the same way.
 */
export function clubConsoleLinks(): ShellApp[] {
  return [
    {
      id: 'admin',
      name: 'Yönetim',
      description: 'Kişiler ve etkinlikler',
      icon: 'shield-check',
      url: process.env.NEXT_PUBLIC_ADMIN_URL ?? 'https://admin.yildizskylab.com',
    },
    {
      id: 'forms',
      name: 'Forms',
      description: 'Formlar ve başvurular',
      icon: 'clipboard-list',
      url: process.env.NEXT_PUBLIC_FORMS_ADMIN_URL ?? 'https://forms.yildizskylab.com/admin',
    },
    {
      id: 'notify',
      name: 'Notify',
      description: 'E-posta ve bildirim gönderimi',
      icon: 'send',
      url: mailOrigin(),
    },
  ];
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
