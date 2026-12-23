'use client';

// A panel small enough for a module's own tests and local work: an address in memory, the module's
// menu, its page and answers in place of the product's API.
import { useMemo, useState } from 'react';
import { addressUnder } from './address.ts';
import type { PanelContext, PanelModuleApp, PanelModuleLink, PanelModuleMenu } from './contract.ts';
import {
  createPanelContext,
  moduleLocation,
  PanelModuleProvider,
  useModuleMenu,
  withTheme,
} from './shell.tsx';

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
  /** Hears the names the module gives its pages. */
  onTitle?: PanelContext['setTitle'];
  /** The other products' addresses the module may ask for: `{ forms: 'https://forms.example' }`. */
  products?: Readonly<Record<string, string>>;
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
  const [{ prefix, api, user, onNavigate, onError, onTitle, products }] = useState(() => ({
    prefix: props.prefix ?? '/modul',
    api: props.api,
    user: props.user ?? { id: 'test-user', name: 'Deneme Kişisi' },
    onNavigate: props.onNavigate,
    onError: props.onError,
    onTitle: props.onTitle,
    products: props.products ?? {},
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
        setTitle: onTitle ?? (() => {}),
        products,
        reportError: onError ?? ((error, info) => console.error('panel module error', error, info)),
      }),
    [prefix, api, user, onNavigate, onError, onTitle, products],
  );
  const ctx = useMemo(() => withTheme(base, theme), [base, theme]);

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
  const groups = new Map<string | undefined, PanelModuleLink[]>();
  for (const link of state.status === 'ready' ? state.links : []) {
    groups.set(link.group, [...(groups.get(link.group) ?? []), link]);
  }
  return (
    <nav aria-label={menu.section.label} aria-busy={state.status === 'loading'}>
      {state.status === 'failed' && (
        <p role="alert">
          Yüklenemedi <button onClick={state.retry}>Yeniden dene</button>
        </p>
      )}
      {[...groups].map(([group, links]) => {
        const drawn = links.map((link) => <TestLink key={link.path} link={link} ctx={ctx} />);
        return group === undefined ? (
          drawn
        ) : (
          <div key={group} role="group" aria-label={group}>
            {drawn}
          </div>
        );
      })}
    </nav>
  );
}

function TestLink({ link, ctx }: { link: PanelModuleLink; ctx: PanelContext }) {
  return (
    <a
      href={ctx.href(link.path)}
      onClick={(event) => {
        event.preventDefault();
        ctx.navigate(link.path);
      }}
    >
      {link.label}
      {link.badge === undefined ? null : ` ${link.badge}`}
    </a>
  );
}
