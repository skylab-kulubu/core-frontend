import type { PanelModule } from './registry';

/** A module's error, named by module and build, on the panel's error path (the console today). */
export function reportModuleError(
  module: Pick<PanelModule, 'id' | 'version'>,
  error: unknown,
  info: Readonly<Record<string, string>> = {},
): void {
  console.error(`panel module ${module.id} ${module.version}`, info, error);
}
