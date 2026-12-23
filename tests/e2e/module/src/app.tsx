import {
  Link,
  useModuleNavigate,
  useModuleTitle,
  type PanelModuleApp,
} from '@skylab-kulubu/panel-modul';
import { AppShellFill, Button } from '@skylab-kulubu/skylcn-ui';
import * as React from 'react';
import { useEffect, useState, type ReactNode } from 'react';
import './app.css';

// The spec compares it with the React the panel shares
(globalThis as { exampleModuleReact?: unknown }).exampleModuleReact = React;

const SENDS = ['Bahar tanışması', 'Atölye hatırlatması', 'Sertifikan hazır'];

function Page({ title, children }: { title: string; children: ReactNode }) {
  useModuleTitle(title);
  return (
    <div className="example-page space-y-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <ul className="border-border-subtle bg-card divide-border-subtle divide-y rounded-xl border">
      {children}
    </ul>
  );
}

function Home() {
  const [count, setCount] = useState(0);
  return (
    <Page title="Özet">
      <Rows>
        <li className="flex items-center justify-between p-4 text-sm">
          <span>Bekleyen gönderim</span>
          <span>{SENDS.length}</span>
        </li>
      </Rows>
      <Button onClick={() => setCount(count + 1)}>Sayaç {count}</Button>
    </Page>
  );
}

function Sends() {
  const navigate = useModuleNavigate();
  return (
    <Page title="Gönderimler">
      <Rows>
        {SENDS.map((name, index) => (
          <li key={name} className="p-4 text-sm">
            <Link to={`/sends/${index}`} className="hover:underline">
              {name}
            </Link>
          </li>
        ))}
      </Rows>
      <Button variant="outline" onClick={() => navigate('/sends?filtre=bekleyen')}>
        Bekleyenler
      </Button>
      {/* Longer than the window: a page opened from its foot starts at its top */}
      <div style={{ height: '200vh' }} />
      <Link to="/sends/2">Son gönderim</Link>
    </Page>
  );
}

/** A list that fits the window: its rows move, the page does not. */
function Log() {
  useModuleTitle('Posta takibi');
  return (
    <AppShellFill>
      <h1 className="text-2xl font-semibold">Posta takibi</h1>
      <div
        role="region"
        aria-label="Kayıtlar"
        tabIndex={0}
        style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto' }}
      >
        <div style={{ height: '300vh' }} />
        <p>Son kayıt</p>
      </div>
    </AppShellFill>
  );
}

function Broken(): ReactNode {
  throw new Error('example module: broken while drawing');
}

function BreaksWhenLeft() {
  useEffect(
    () => () => {
      throw new Error('example module: broken while closing');
    },
    [],
  );
  return <Page title="Bırakırken bozulan">Açık</Page>;
}

const App: PanelModuleApp = ({ path }) => {
  const [page, id] = path;
  if (!page) return <Home />;
  if (page === 'sends' && id) {
    return <Page title={SENDS[Number(id)] ?? 'Gönderim'}>Taslak</Page>;
  }
  if (page === 'sends') return <Sends />;
  if (page === 'people') return <Page title="Kişiler">Liste boş</Page>;
  if (page === 'log') return <Log />;
  if (page === 'broken') return <Broken />;
  if (page === 'breaks-when-left') return <BreaksWhenLeft />;
  return <Page title="Sayfa yok">Notify’da böyle bir sayfa yok.</Page>;
};

export default App;
