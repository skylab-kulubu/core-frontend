import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import {
  Link,
  useModuleNavigate,
  useModuleTitle,
  usePanelContext,
  type PanelModuleApp,
  type PanelModuleMenu,
} from './index.ts';
import NextLink from './next-shim/link.tsx';
import { usePathname, useRouter, useSearchParams } from './next-shim/navigation.ts';
import { PanelTestShell } from './test.tsx';

const Page: PanelModuleApp = ({ path }) => {
  const query = useSearchParams();
  return (
    <main>
      <h1>{`/${path.join('/')}`}</h1>
      <p>{`path ${usePathname()} tab ${query.get('tab') ?? 'none'}`}</p>
      <Link to="/sends/42?tab=opens" className="own">
        Gönderim
      </Link>
      <NextLink href="/lists" title="Listeler">
        Listeler
      </NextLink>
    </main>
  );
};

it('draws the module at an address and follows its links', async () => {
  const user = userEvent.setup();
  const onNavigate = jest.fn();
  render(<PanelTestShell app={Page} at="/templates?tab=all" onNavigate={onNavigate} />);
  expect(screen.getByRole('heading')).toHaveTextContent('/templates');
  expect(screen.getByText('path /templates tab all')).toBeInTheDocument();

  const link = screen.getByRole('link', { name: 'Gönderim' });
  expect(link).toHaveAttribute('href', '/modul/sends/42?tab=opens');
  expect(link).toHaveClass('own');
  await user.click(link);
  expect(onNavigate).toHaveBeenCalledWith('/modul/sends/42?tab=opens', {
    replace: false,
    scroll: true,
  });
  expect(screen.getByText('path /sends/42 tab opens')).toBeInTheDocument();

  await user.click(screen.getByRole('link', { name: 'Listeler' }));
  expect(screen.getByRole('heading')).toHaveTextContent('/lists');
});

it('leaves a new tab and a cancelled click alone', async () => {
  const user = userEvent.setup();
  const onNavigate = jest.fn();
  const App: PanelModuleApp = () => (
    <div onClick={(event) => event.preventDefault()}>
      <Link to="/a">yeni sekme</Link>
      <Link to="/b" target="_blank">
        hedefli
      </Link>
      <Link to="/c" onClick={(event) => event.preventDefault()}>
        iptal
      </Link>
    </div>
  );
  render(<PanelTestShell app={App} onNavigate={onNavigate} />);
  await user.keyboard('{Meta>}');
  await user.click(screen.getByText('yeni sekme'));
  await user.keyboard('{/Meta}');
  await user.click(screen.getByText('hedefli'));
  await user.click(screen.getByText('iptal'));
  expect(onNavigate).not.toHaveBeenCalled();
});

it.each(['//evil.example', '/../users', '/a%2fb', 'javascript:alert(1)'])(
  'draws a link to %s without an address and reports it',
  async (to) => {
    const user = userEvent.setup();
    const onNavigate = jest.fn();
    const onError = jest.fn();
    const App: PanelModuleApp = () => (
      <>
        <Link to={to}>kötü</Link>
        <NextLink href={to}>kötü next</NextLink>
      </>
    );
    render(<PanelTestShell app={App} onNavigate={onNavigate} onError={onError} />);
    for (const text of ['kötü', 'kötü next']) {
      expect(screen.getByText(text)).not.toHaveAttribute('href');
      await user.click(screen.getByText(text));
    }
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.any(Error), { link: to });
  },
);

it('gives next/navigation screens push and replace, the same router between renders', async () => {
  const user = userEvent.setup();
  const onNavigate = jest.fn();
  const routers = new Set<unknown>();
  const App: PanelModuleApp = () => {
    const router = useRouter();
    routers.add(router);
    return (
      <>
        <button onClick={() => router.push('/sends?page=2', { scroll: false })}>push</button>
        <button onClick={() => router.replace('/lists')}>replace</button>
      </>
    );
  };
  const { rerender } = render(<PanelTestShell app={App} onNavigate={onNavigate} theme="dark" />);
  await user.click(screen.getByText('push'));
  await user.click(screen.getByText('replace'));
  rerender(<PanelTestShell app={App} onNavigate={onNavigate} theme="light" />);
  expect(onNavigate.mock.calls).toEqual([
    ['/modul/sends?page=2', { replace: false, scroll: false }],
    ['/modul/lists', { replace: true, scroll: true }],
  ]);
  expect(routers.size).toBe(1);
});

it("answers the module's calls", async () => {
  const api = jest.fn((path: string) => (path === '/v1/sends?page=1' ? [{ id: 1 }] : undefined));
  const App: PanelModuleApp = ({ ctx }) => {
    const [text, setText] = useState('');
    useEffect(() => {
      void (async () => {
        const found = await ctx.bff('/v1/sends?page=1');
        const missing = await ctx.bff('/v1/none');
        setText(`${found.status} ${JSON.stringify(await found.json())} ${missing.status}`);
      })();
    }, [ctx]);
    return <p>{text}</p>;
  };
  render(<PanelTestShell app={App} api={api} />);
  expect(await screen.findByText('200 [{"id":1}] 404')).toBeInTheDocument();
});

const menu: PanelModuleMenu = {
  section: { id: 'notify', label: 'Notify' },
  links: async (ctx) => {
    const access = (await (await ctx.bff('/v1/me/access')).json()) as { approve: boolean };
    return [
      { path: '/', label: 'Özet' },
      ...(access.approve ? [{ path: '/approvals', label: 'Onaylar', badge: 3 }] : []),
    ];
  },
};

it("draws the menu the person's access gives and opens its pages", async () => {
  const user = userEvent.setup();
  render(<PanelTestShell app={Page} menu={menu} api={() => ({ approve: true })} />);
  await user.click(await screen.findByRole('link', { name: 'Onaylar 3' }));
  expect(screen.getByRole('heading')).toHaveTextContent('/approvals');
});

it('waits for the menu, says when it fails and asks again', async () => {
  const user = userEvent.setup();
  const onError = jest.fn();
  let answers = 0;
  const failsOnce: PanelModuleMenu = {
    ...menu,
    links: async () => {
      answers += 1;
      if (answers === 1) throw new Error('no');
      return [{ path: '/', label: 'Özet' }];
    },
  };
  const { rerender } = render(<PanelTestShell menu={failsOnce} onError={onError} theme="dark" />);
  const nav = screen.getByRole('navigation', { name: 'Notify' });
  expect(nav).toHaveAttribute('aria-busy', 'true');
  expect(await screen.findByRole('alert')).toHaveTextContent('Yüklenemedi');
  expect(nav).toHaveAttribute('aria-busy', 'false');
  expect(onError).toHaveBeenCalledWith(expect.any(Error), { menu: 'notify' });

  await user.click(screen.getByRole('button', { name: 'Yeniden dene' }));
  expect(await screen.findByRole('link', { name: 'Özet' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  rerender(<PanelTestShell menu={failsOnce} onError={onError} theme="light" />);
  expect(screen.getByRole('link', { name: 'Özet' })).toBeInTheDocument();
  expect(answers).toBe(2);
});

it('takes links given at once, and one that throws at once as a failure', async () => {
  const onError = jest.fn();
  const plain: PanelModuleMenu = { ...menu, links: () => [{ path: '/', label: 'Özet' }] };
  const throwing: PanelModuleMenu = {
    ...menu,
    links: () => {
      throw new Error('no');
    },
  };
  const { rerender } = render(<PanelTestShell menu={plain} onError={onError} />);
  expect(await screen.findByRole('link', { name: 'Özet' })).toBeInTheDocument();
  rerender(<PanelTestShell menu={throwing} onError={onError} />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});

it.each([undefined, null, {}, 'x'])('takes links that are %p as a failure', async (links) => {
  const onError = jest.fn();
  const wrong = { ...menu, links: async () => links } as unknown as PanelModuleMenu;
  render(<PanelTestShell menu={wrong} onError={onError} />);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(onError).toHaveBeenCalledWith(expect.any(TypeError), { menu: 'notify' });
});

it('refreshes the menu from a page and keeps the old links until the new ones come', async () => {
  const user = userEvent.setup();
  const onError = jest.fn();
  const asked: { resolve(badge: number): void; reject(error: Error): void }[] = [];
  const counting: PanelModuleMenu = {
    ...menu,
    links: () =>
      new Promise((resolve, reject) => {
        asked.push({
          resolve: (badge) => resolve([{ path: '/approvals', label: 'Onaylar', badge }]),
          reject,
        });
      }),
  };
  const App: PanelModuleApp = ({ ctx }) => <button onClick={ctx.refreshMenu}>Onayla</button>;
  render(<PanelTestShell app={App} menu={counting} onError={onError} />);
  await act(async () => asked[0]!.resolve(3));
  expect(screen.getByRole('link', { name: 'Onaylar 3' })).toBeInTheDocument();

  await user.click(screen.getByText('Onayla'));
  expect(asked).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Onaylar 3' })).toBeInTheDocument();
  await act(async () => asked[1]!.resolve(2));
  expect(screen.getByRole('link', { name: 'Onaylar 2' })).toBeInTheDocument();

  await user.click(screen.getByText('Onayla'));
  await act(async () => asked[2]!.reject(new Error('no')));
  expect(screen.getByRole('link', { name: 'Onaylar 2' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(onError).toHaveBeenCalledTimes(1);

  // Of two askings the later one counts
  await user.click(screen.getByText('Onayla'));
  await user.click(screen.getByText('Onayla'));
  await act(async () => asked[4]!.resolve(0));
  await act(async () => asked[3]!.resolve(9));
  expect(screen.getByRole('link', { name: 'Onaylar 0' })).toBeInTheDocument();
});

it('draws the links of a group together', async () => {
  const grouped: PanelModuleMenu = {
    ...menu,
    links: () => [
      { path: '/', label: 'Özet' },
      { path: '/templates', label: 'Şablonlar', group: 'Yönetim' },
      { path: '/lists', label: 'Listeler', group: 'Yönetim' },
    ],
  };
  render(<PanelTestShell menu={grouped} />);
  const group = await screen.findByRole('group', { name: 'Yönetim' });
  expect(within(group).getAllByRole('link')).toHaveLength(2);
});

it('takes the name back for a module that left it', () => {
  const onTitle = jest.fn();
  const App: PanelModuleApp = ({ ctx }) => {
    useEffect(() => ctx.setTitle('Özet'), [ctx]);
    return null;
  };
  const { unmount } = render(<PanelTestShell app={App} onTitle={onTitle} />);
  unmount();
  expect(onTitle.mock.calls).toEqual([['Özet'], [null]]);
});

it('names the page and takes the name back when it closes', async () => {
  const user = userEvent.setup();
  const onTitle = jest.fn();
  function Named({ title }: { title: string }) {
    useModuleTitle(title);
    return null;
  }
  const App: PanelModuleApp = ({ path }) => (
    <>
      <Named key={path.join()} title={path[0] ?? 'Özet'} />
      <Link to="/sends">git</Link>
    </>
  );
  render(<PanelTestShell app={App} onTitle={onTitle} />);
  await user.click(screen.getByText('git'));
  expect(onTitle.mock.calls).toEqual([['Özet'], [null], ['sends']]);
});

it('leaves out a menu link outside the module and reports it', async () => {
  const onError = jest.fn();
  const mixed: PanelModuleMenu = {
    ...menu,
    links: () => [
      { path: '//evil.example', label: 'Kötü' },
      { path: '/sends', label: 'Gönderimler' },
    ],
  };
  render(<PanelTestShell menu={mixed} onError={onError} />);
  expect(await screen.findByRole('link', { name: 'Gönderimler' })).toBeInTheDocument();
  expect(screen.queryByText('Kötü')).not.toBeInTheDocument();
  expect(onError).toHaveBeenCalledTimes(1);
});

it('says so when there is no panel around the module', () => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  function Lost() {
    usePanelContext();
    useModuleNavigate();
    return null;
  }
  expect(() => render(<Lost />)).toThrow('No panel around this module');
  quiet.mockRestore();
});
