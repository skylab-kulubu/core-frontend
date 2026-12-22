'use client';

// A panel small enough for a module's own tests and local work: an address in memory, the module's
// menu, its page and answers in place of the product's API.
import { useMemo, useState } from 'react';
import { addressUnder } from './address.js';
import type { PanelContext, PanelModuleApp, PanelModuleMenu } from './contract.js';
import { createPanelContext, moduleLocation, PanelModuleProvider, useModuleMenu } from './shell.js';

/**
 * Answers the module's API calls. `path` is as the module wrote it (`/v1/sends?page=2`). A Response
 * is given as it is, `undefined` is a 404, anything else is the JSON of a 200.
 */
export type TestApi = (path: string, init: RequestInit) => unknown;

export type PanelTestShellProps = Readonly<{
  /** The module's `./app`. */
  app?: PanelModuleApp;
  /** The module's `./menu`. */
  menu?: PanelModuleMenu;
  /** The page to open, from the module's root. Read once, as are the props below but `theme`. */
  at?: string;
  prefix?: string;
  user?: PanelContext['user'];
  api?: TestApi;
  /** Hears every move with the panel's address (`/modul/sends`). */
  onNavigate?(href: string, options: { replace: boolean; scroll: boolean }): void;
  /** Hears what the module reports; written to the console without it. */
  onError?: PanelContext['reportError'];
  theme?: PanelContext['theme'];
}>;

const API = '/api/bff/modul';

async function answer(api: TestApi | undefined, path: string, init: RequestInit) {
  const result = await api?.(path, init);
  if (result instanceof Response) return result;
  if (result === undefined) {
    return new Response(JSON.stringify({ title: `No answer for ${path}`, status: 404 }), {
      status: 404,
      headers: { 'Content-Type': 'application/problem+json' },
    });
  }
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function PanelTestShell(props: PanelTestShellProps) {
  const { app: App, menu, theme = 'dark' } = props;
  const [{ prefix, api, user, onNavigate, onError }] = useState(() => ({
    prefix: props.prefix ?? '/modul',
    api: props.api,
    user: props.user ?? { id: 'test-user', name: 'Deneme Kişisi' },
    onNavigate: props.onNavigate,
    onError: props.onError,
  }));
  const [href, setHref] = useState(() => addressUnder(prefix, props.at ?? '/', true));

  const base = useMemo(
    () =>
      createPanelContext({
        prefix,
        product: 'modul',
        user,
        theme: 'dark',
        navigate(next, options) {
          setHref(next);
          onNavigate?.(next, options);
        },
        send: (url, init, headers) => answer(api, url.slice(API.length), { ...init, headers }),
        reportError: onError ?? ((error, info) => console.error('panel module error', error, info)),
      }),
    [prefix, api, user, onNavigate, onError],
  );
  const ctx = useMemo((): PanelContext => ({ ...base, theme }), [base, theme]);

  const location = useMemo(() => {
    const url = new URL(href, 'https://panel.invalid');
    return moduleLocation(prefix, url.pathname, url.search)!;
  }, [prefix, href]);

  return (
    <PanelModuleProvider ctx={ctx} location={location}>
      {menu && <TestMenu menu={menu} ctx={ctx} />}
      {App && <App path={location.path} ctx={ctx} />}
    </PanelModuleProvider>
  );
}

function TestMenu({ menu, ctx }: { menu: PanelModuleMenu; ctx: PanelContext }) {
  const state = useModuleMenu(menu, ctx);
  return (
    <nav aria-label={menu.section.label} aria-busy={state.status === 'loading'}>
      {state.status === 'failed' && (
        <p role="alert">
          Yüklenemedi <button onClick={state.retry}>Yeniden dene</button>
        </p>
      )}
      {state.status === 'ready' &&
        state.links.map(({ path, label, badge }) => (
          <a
            key={path}
            href={ctx.href(path)}
            onClick={(event) => {
              event.preventDefault();
              ctx.navigate(path);
            }}
          >
            {label}
            {badge === undefined ? null : ` ${badge}`}
          </a>
        ))}
    </nav>
  );
}
