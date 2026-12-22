let closing = 0;

/** Called as a module's page is taken down, before the module's own cleanup runs. */
export function noteModuleClosing(): void {
  closing += 1;
  // React hands a cleanup's error to its boundary within the same task
  setTimeout(() => {
    closing -= 1;
  });
}

export function moduleJustClosed(): boolean {
  return closing > 0;
}
