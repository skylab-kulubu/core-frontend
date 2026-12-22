'use client';

// `next/link` in a module's build. Only what the first module's screens use: an address of the
// module and an anchor's own props.
//
// Imported by the package's name, not by a path: a module bundles this file, while the package
// itself is the panel's one copy. A path would bundle a second copy, with a context of its own.
import { Link as ModuleLink, type LinkProps as ModuleLinkProps } from '@skylab-kulubu/panel-modul';

export type LinkProps = Omit<ModuleLinkProps, 'to'> & { href: string };

export default function Link({ href, ...props }: LinkProps) {
  return <ModuleLink {...props} to={href} />;
}
