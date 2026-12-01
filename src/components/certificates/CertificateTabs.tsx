'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { useAuth } from '@/context/AuthContext';
import { certificateTabs, type CertificateTabHref } from '@/lib/certificate-tabs';

/**
 * Şablonlar · Yazı tipleri · Varsayılanlar: the certificate pages as the tabs of one page,
 * under its title. A person with one of them sees no tabs.
 */
export function CertificateTabs({ active }: { active: CertificateTabHref }) {
  const { user } = useAuth();
  const tabs = certificateTabs(user?.groups ?? [], user?.roles ?? []);
  if (tabs.length < 2) return null;
  return (
    <TabsNav
      aria-label="Sertifika şablonları"
      items={tabs.map(({ href, label }) => ({ href, label }))}
      activeHref={active}
    />
  );
}
