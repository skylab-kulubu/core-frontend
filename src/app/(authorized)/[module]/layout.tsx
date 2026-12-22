import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ModulePlace } from '@/components/modules/ModulePlace';
import { isModulePrefix } from '@/lib/modules/registry';
import { readModuleAt } from '@/lib/modules/server';

/**
 * Every address the panel has no page of its own for: a runtime module's, when core lists one with
 * this prefix for the person, and the not-found page inside the chrome (404) otherwise. The panel's
 * routes match before this one. The module is drawn here, not in the page, so it stays as the
 * person moves about inside it. No `loading.tsx` may be above or beside this file: it would start
 * the answer, with a 200, before `notFound()`.
 */
export default async function ModuleLayout({
  params,
  children,
}: Readonly<{ params: Promise<{ module: string }>; children: ReactNode }>) {
  const prefix = `/${(await params).module}`;
  if (!isModulePrefix(prefix)) notFound();
  const found = await readModuleAt(prefix);
  if (!found) notFound();
  return (
    <>
      {children}
      <ModulePlace key={prefix} prefix={prefix} known={found === 'unknown' ? undefined : found} />
    </>
  );
}
