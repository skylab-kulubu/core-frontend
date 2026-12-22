# @skylab-kulubu/panel-modul

SKY LAB yönetim paneli (kabuk), bir ürünün yönetim ekranlarını o ürünün kendi derlemesinden, tarayıcıda çalışırken yükler. Bu paket ikisi arasındaki tek bağdır: modülün panele ne verdiğini, panelin modüle ne verdiğini tanımlar.

Panel ve bütün modüller paketin **tek kopyasını** kullanır; kopyayı panel verir. React da öyledir: paket React'i içermez, `peerDependencies`'te ister.

## Modül ne verir

| Dosya    | Varsayılan dışa aktarım | Ne olur                                                        |
| -------- | ----------------------- | -------------------------------------------------------------- |
| `./menu` | `PanelModuleMenu`       | Kenar çubuğunda ürünün bölümü                                  |
| `./app`  | `PanelModuleApp`        | Ürünün bütün sayfaları; `path` modül kökünden sonraki parçalar |

```tsx
// menu.ts
import type { PanelModuleMenu } from '@skylab-kulubu/panel-modul';

export default {
  section: { id: 'notify', label: 'Notify' },
  async links(ctx) {
    const response = await ctx.bff('/v1/me/access');
    if (!response.ok) throw new Error(`access: ${response.status}`);
    const access = await response.json();
    return [
      { path: '/', label: 'Özet', icon: 'layout-dashboard' },
      ...(access.sends ? [{ path: '/sends', label: 'Gönderimler', icon: 'send' }] : []),
    ];
  },
} satisfies PanelModuleMenu;
```

```tsx
// app.tsx
import { Link, type PanelModuleApp } from '@skylab-kulubu/panel-modul';

const App: PanelModuleApp = ({ path, ctx }) => {
  const [page, id] = path;
  if (page === 'sends' && id) return <Send id={id} />;
  return <Link to="/sends">Gönderimler</Link>;
};
export default App;
```

`./menu` bileşen değil **veridir**; bölümü panel çizer. `links` doğrudan bir liste ya da söz (`Promise`) döndürür:

- Cevap gelene kadar bölümün adı ve bir iskelet görünür.
- Söz reddedilirse ya da işlev hata fırlatırsa bölümde "Yüklenemedi · Yeniden dene" kartı çıkar; düğme `links`'i yeniden çağırır. Bu yüzden API'nin cevabı kullanılamıyorsa hata fırlatın. Boş liste "bu kişinin açabileceği sayfa yok" demektir.

## Panel ne verir

`ctx` (`PanelContext`) iki dosyaya da gelir; bileşenler `usePanelContext()` ile de okur.

| Alan                                   | Ne yapar                                                              |
| -------------------------------------- | --------------------------------------------------------------------- |
| `user`                                 | Oturumdaki kişinin kimliği ve adı                                     |
| `navigate(to, { replace?, scroll? }?)` | Modülün bir sayfasını açar                                            |
| `href(to)`                             | Sayfanın paneldeki adresi: `/sends` → `/notify/sends`                 |
| `bff(path, init?)`                     | Ürünün kendi API'sini panelin sunucusu üzerinden çağırır: `/v1/sends` |
| `reportError(error, info?)`            | Hatayı modülün adıyla panele bildirir                                 |
| `theme`                                | `light` ya da `dark`                                                  |

Yardımcılar: `Link`, `useModuleNavigate`, `useModulePathname`, `useModuleSearchParams`, `usePanelContext`, `CONTRACT_MAJOR`.

**Adresler her zaman modülün kökünden yazılır** (`/`, `/sends/42?tab=opens`); önek yazılmaz, modül önekini bilmez. Değerler `encodeURIComponent` ile yazılır.

## Modül ne yapamaz

- **Token görmez.** Bağlamda token yoktur, istenemez de. Token'ı panelin sunucusu `bff` çağrısına ekler. Modülün yazdığı `Authorization`, `Cookie` ve `X-Admin-Request` başlıkları atılır.
- **Kendi öneki ve kendi API yolu dışına çıkamaz.** `//adres`, `..`, `%2f` gibi kodlanmış eğik çizgi, `javascript:` ve tam adresler reddedilir: `navigate` ile `href` `PanelModuleAddressError` fırlatır, `bff` aynı hatayla reddeder, `Link` adressiz çizilir ve hatayı bildirir. Başka bir siteye ya da panelin başka bir sayfasına bağlantı sıradan `<a href>` ile verilir.
- **`next/*` ve panelin kendi kodunu içe aktarmaz.** `@skylab-kulubu/panel-modul/shell` de panelindir.
- **React'i, `react-dom`'u, skylcn-ui'yi ve bu paketi paketlemez**; hepsini panelden alır.
- `window.location` ve `window.history`'ye adres yazarken `ctx.href(...)` kullanır; önek yalnız oradan gelir.

Bu denetimler yanlışlığı önler, düşman kodu durdurmaz: modül panelin sayfasında çalışır. Bu yüzden panel yalnız kulübün kendi depolarından derlenen modülleri yükler.

## Modülün derlemesi

```ts
const fromShell = { singleton: true, import: false, requiredVersion: false };

pluginModuleFederation({
  name: 'skynotify',
  exposes: { './menu': './src/menu.ts', './app': './src/app.tsx' },
  shared: {
    react: fromShell,
    'react/jsx-runtime': fromShell,
    'react-dom': fromShell,
    '@skylab-kulubu/skylcn-ui': fromShell,
    '@skylab-kulubu/panel-modul': fromShell,
  },
});
```

### `next/link` ve `next/navigation`

Ürünün kendi Next.js uygulamasında da çalışan ekranlar, modül derlemesinde takma adla bu paketin karşılıklarına bağlanır:

```ts
resolve: {
  alias: {
    'next/link$': '@skylab-kulubu/panel-modul/next-shim/link',
    'next/navigation$': '@skylab-kulubu/panel-modul/next-shim/navigation',
  },
},
```

Karşılıklar bilerek dardır: `Link` (`href` ve `<a>` özellikleri), `useRouter()` (`push`, `replace`, `{ scroll }`), `usePathname()`, `useSearchParams()`. Bunların dışındakiler (`router.refresh`, `redirect`, `notFound`, `next/dynamic`) yoktur; modülde sunucu yoktur.

skylcn-ui bileşenleri de iç bağlantı çizer. Panelin bağlantı bileşeni modülün önekini bilmediği için modül kendi ağacını `<SkylcnProvider linkComponent={Link}>` ile sarar (`Link`: `next-shim/link`).

## Test

`@skylab-kulubu/panel-modul/test`, modülü panelsiz çizer: adres bellekte durur, API cevaplarını test verir.

```tsx
import { PanelTestShell } from '@skylab-kulubu/panel-modul/test';

render(
  <PanelTestShell
    app={App}
    menu={menu}
    at="/sends?page=2"
    api={(path) => (path.startsWith('/v1/sends') ? { items: [] } : undefined)}
  />,
);
```

`api` bir `Response` döndürürse o verilir, `undefined` 404 olur, başka her değer 200'ün JSON'udur. `onNavigate` ve `onError` modülün gezinmesini ve bildirdiği hataları dinler. Kabuk `Response` ve `Headers` sınıflarını ister: tarayıcıda, Node'da ve vitest'te vardır, jest'in jsdom ortamına eklenmesi gerekir ([örnek](jest.environment.cjs)).

## Panel tarafı (`/shell`)

- `createPanelContext(...)`: bağlamı kurar; adres denetimleri buradadır. `useMemo` içinde tutulur. Tema değişince `{ ...ctx, theme }` yeter, işlevler aynı kalır.
- `moduleLocation(prefix, pathname, search)`: açık sayfanın modüldeki yeri; modülün adresi değilse `null` (404).
- `PanelModuleProvider`: `./app`'in çevresine konur.
- `useModuleMenu(menu, ctx)`: menünün durumu (`loading`, `ready`, `failed`), bağlantıları ve `retry`.
- `carriesContract(contract)`: panel bu ana sürümü taşıyor mu.

## Sürüm politikası

Paket SemVer izler. `CONTRACT_MAJOR` paketin ana sürümüdür; panelin kataloğu her modülün hangi ana sürüme göre derlendiğini yazar. Panel taşımadığı ana sürümün modülünü hiç yüklemez; yerinde yüklenemeyen modülün kartı görünür.

Bu sürüm yalnız paketindir. Bir modül derlemesinin yolu SemVer taşımaz, derlemenin kimliğini taşır: `/_mf/notify/sha-1a2b3c4/remoteEntry.js`.

- **Yama:** davranışı değiştirmeyen düzeltme.
- **Ara sürüm:** yeni isteğe bağlı alan, yeni yardımcı. Eski modül yeni panelde olduğu gibi çalışır. Yeni bir yardımcıyı kullanan modül, panel o sürüme geçtikten sonra yayımlanır: çalışan kopya panelinkidir.
- **Ana sürüm:** var olan bir modülü bozan her değişiklik (alan kaldırmak, anlamını değiştirmek, zorunlu alan eklemek). Panel yeni ana sürüme geçerken eskisini bir yayın boyunca birlikte taşır; modüller o arada geçer, sonra eski sürüm kalkar.

Her değişiklik bir Changesets kaydıyla gelir: `pnpm changeset`.

## Geliştirme

```bash
pnpm --filter @skylab-kulubu/panel-modul check   # tipler, testler, derleme
pnpm --filter @skylab-kulubu/panel-modul pack    # yayımlanacak paketin kendisi
```
