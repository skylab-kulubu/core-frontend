'use client';

// `next/navigation` in a module's build. Only what the first module's screens use: push and replace
// with `scroll`, the path and the query. Imported by the package's name for the reason in link.tsx.
import { useMemo } from 'react';
import {
  useModuleNavigate,
  useModulePathname,
  useModuleSearchParams,
} from '@skylab-kulubu/panel-modul';

type RouterOptions = Readonly<{ scroll?: boolean }>;

export type ModuleRouter = Readonly<{
  push(href: string, options?: RouterOptions): void;
  replace(href: string, options?: RouterOptions): void;
}>;

/** The same object between renders, as Next's is. */
export function useRouter(): ModuleRouter {
  const navigate = useModuleNavigate();
  return useMemo(
    () => ({
      push: (href, options) => navigate(href, { scroll: options?.scroll }),
      replace: (href, options) => navigate(href, { scroll: options?.scroll, replace: true }),
    }),
    [navigate],
  );
}

/** From the module's root, so a screen reads the same path here and in the product's own app. */
export function usePathname(): string {
  return useModulePathname();
}

export function useSearchParams(): URLSearchParams {
  return useModuleSearchParams();
}
