import {
  canManageCertificateTemplates,
  canUseCertificates,
  isLeader,
  isPrivileged,
} from '@/lib/auth/groups';

/** The certificate pages, one menu item (Sertifika şablonları) with a tab each; each keeps its address. */
export const CERTIFICATE_TABS = [
  { href: '/certificates/templates', label: 'Şablonlar' },
  { href: '/certificates/fonts', label: 'Yazı tipleri' },
  { href: '/certificates/defaults', label: 'Varsayılanlar' },
] as const;

export type CertificateTabHref = (typeof CERTIFICATE_TABS)[number]['href'];

/**
 * The tabs this person sees, by the same rules the menu had for the three pages:
 * the templates for whoever uses certificates, the fonts for who makes templates,
 * the defaults for YK, ADMIN, DK, a team leader and who binds templates.
 */
export function certificateTabs(
  groups: readonly string[],
  roles: readonly string[],
): (typeof CERTIFICATE_TABS)[number][] {
  return CERTIFICATE_TABS.filter((tab) => {
    if (tab.href === '/certificates/fonts') return canManageCertificateTemplates(groups, roles);
    if (tab.href === '/certificates/defaults') {
      return (
        isPrivileged(groups) || isLeader(groups) || roles.includes('certificate:binding:manage')
      );
    }
    return canUseCertificates(groups, roles);
  });
}
