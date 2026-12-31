## SKY LAB yönetim paneli (core-frontend)

Next.js 16 (App Router) ile geliştirilmiş SKY LAB yönetim paneli.

- Next sürüm: `package.json`'daki (16.4)
- Paket yöneticisi: pnpm
- UI: Tailwind CSS (yalnızca Tailwind renkleri; ihtiyaç olursa `tailwind.config.*` ile eklenir)
- Adres: `https://admin.yildizskylab.com` (production), `https://sandbox-admin.yildizskylab.com` (sandbox)
- Not: Responsivity şu an kapsam dışı (gereksinim)

## İçindekiler

- Proje Mimari Özeti
- Hızlı Başlangıç
- Çevre Değişkenleri (.env)
- Komutlar
- Geliştirme Notları (Next 16 değişiklikleri, dynamic routes)
- Kimlik Doğrulama ve Akış
- API Katmanı
- Dağıtım ve Domain

## Proje Mimari Özeti

- `src/app`: App Router sayfaları ve API route’ları
  - `app/api/*`: Frontend-proxy API uçları (ör. `auth`, `users`, `announcements`, `events`)
  - Ör. `src/app/api/auth/login/route.ts`: OAuth başlangıcına yönlendirir (GET)
- `src/lib`: İstemciler ve yardımcı katmanlar
  - `lib/api/client.ts`: Genel API istemcisi
  - `lib/api/server-client.ts`: Sunucu tarafı fetch wrapper’ı (cookie/token yönetimi)
  - `lib/auth/oauth2.ts`: OAuth2 URL üretimi, token alma/yenileme
- `src/components`: Form ve UI bileşenleri
- `packages/panel-modul`: panel ile panelin çalışırken yüklediği ürün modülleri arasındaki sözleşme paketi (`@skylab-kulubu/panel-modul`); kuralları kendi README'sinde

### Ürün modülleri

Bir ürünün yönetim ekranları panelin içinde, ürünün kendi derlemesinden çalışır (`src/lib/modules`, `src/components/modules`). Core'un `GET /v1/users/me/shell` cevabında uygulamanın `module` kaydı varsa menüde o ürünün bölümü, `/<önek>` altında sayfaları açılır; kaydı core yalnız uygulamayı açabilen kişiye verir.

- Panel yalnız kendi kökenindeki `/_mf/<uygulama>/sha-<7>/remoteEntry.js` dosyasını, kayıttaki SHA-384 özetiyle yükler. Kural dışı kayıt hiç istenmez; yerinde "yüklenemedi" kartı çıkar, neden konsola yazılır.
- Her yükleme ve hata `POST /api/module-reports` ile panelin sunucusuna bildirilir ve container günlüğüne tek satır `panel-module {...}` olarak yazılır: modül, sürüm, aşama (`menu`, `app`, `links`, `draw`, `module`), süre (ms) ve hata türü (`refused`, `timeout`, `script`, `code`, `other`). Kişi, adres ve hata metni gönderilmez; hatanın kendisi yalnız tarayıcının konsolundadır. Yalnız core'un kişiye listelediği modüller kabul edilir. Kişi başına dakikada en çok 60, süreç başına 600 bildirim alınır. Oturumu core doğruladığı için core cevap vermezken gelen bildirim yazılmaz; hata o sırada yalnız tarayıcının konsolundadır. Son 24 saatin özeti sürecin belleğinde durur, yeni yayında sıfırlanır; bir modül yüklenmediyse ya da hata verdiyse Özet sayfasında ADMIN'e tek satır olarak görünür.
- Modülü olmayan ve hiç bilinmeyen adres aynı ekranı ve 404'ü verir. Bunun için `(authorized)/[module]`'ün üstünde `loading.tsx` olmaz; panelin kendi sayfaları `(authorized)/(panel)` altındadır.
- Modülü menüde olan uygulama sol üstteki konsol geçişinde ayrıca çıkmaz. Panel kaydı reddederse ya da modül yüklenemezse (dosya, özet, sözleşme sürümü, menüsü ya da sayfası) "yüklenemedi" kartı durdukça ürünün kendi adresi geçişte yeniden görünür. Core'da kayıt yoksa geçiş core'un listesidir.
- Yeni bir üst sayfa eklerken adı `RESERVED_SEGMENTS`'e ve core'daki `reservedPrefixes`'e eklenir; testi eksikse söyler.
- Yerel geliştirme: `PANEL_MODULES_DEV=notify=http://localhost:3105 pnpm dev`, `notify`'ın modülünü kendi geliştirme sunucusundan alır (yalnız `next dev`).

## Hızlı Başlangıç

### Gereksinimler

- Node.js 18+
- pnpm 8+

### Kurulum

```bash
pnpm install
```

### Geliştirme Sunucusu

```bash
pnpm dev
# http://localhost:3000
```

### Üretim Derlemesi

```bash
pnpm build
pnpm start
```

## Çevre Değişkenleri (.env.local)

Yerel geliştirme **sandbox**'a karşı yapılır; production API'si ve realm'i yerelde kullanılmaz. `/.env.local` örneği:

```env
NEXT_PUBLIC_API_URL=http://localhost:3000/sandbox-api
NEXT_PUBLIC_CMS_URL=http://localhost:3000/sandbox-api/api
OAUTH2_ISSUER=https://e.yildizskylab.com/realms/e-skylab-sandbox
OAUTH2_CLIENT_ID=admin-local
OAUTH2_REDIRECT_URI=http://localhost:3000/api/auth/callback
APP_URL=http://localhost:3000
```

- **Dev proxy:** `pnpm dev`, `/sandbox-api/*` isteklerini `https://sandbox-api.yildizskylab.com/*` adresine iletir (`next.config.ts`; yalnız `next dev`, `next build` ve imajlar bu yönlendirmeyi içermez). Tarayıcı yalnız `localhost:3000`'e gider. Kulübün kenarı (Traefik) `http://localhost:3000` kökeninden gelen çapraz kökenli isteklere izin vermez: API adresi doğrudan `https://…yildizskylab.com` olursa tarayıcının istekleri CORS'ta durur. `pnpm dev` açılışta böyle bir adresi uyarıyla yazar.
- Port 3000 değilse (3000 doluysa Next başka port seçer) adreslerdeki portu da değiştirin.
- İsteğe bağlı: panodaki GitHub bölümü için `NEXT_PUBLIC_GITHUB_ACTIVITY_URL=http://localhost:3000/sandbox-api/v1/dashboard/github-activity`.
- Giriş Keycloak'a yönlendirmedir, CORS'a takılmaz; kod-token değişimi sunucu tarafında olur. Yerelde sandbox realm'inin yalnız yerel geliştirme için açılmış `admin-local` istemcisi kullanılır: public (sırrı yok, giriş PKCE ile), tek dönüş adresi `http://localhost:3000/api/auth/callback`. `OAUTH2_CLIENT_SECRET` tanımlanmaz. Token'ı sandbox panelinin istemcisi `superadmin`'inkiyle aynı biçimdedir (`aud` core, forms, skycms; core ve forms rolleri, düz `roles`, tam yollu `groups`); `superadmin` localhost'a açık değildir. İstemciyi e-skylab-keycloak'taki `config/sandbox-admin-local-client.sh` kurar. Sandbox hesabınızla girersiniz; panelde ne göreceğinizi sandbox'taki gruplarınız belirler.
- "SkyApp'ten geçiş" sayfası yerelde açılmaz: Keycloak'ın yönetim uçları yalnız panelin kendi istemcisinin token'ını kabul eder (`azp`).
- Canlıdaki değerler (production: `https://api.yildizskylab.com`, realm `e-skylab`, istemci `admin`; sandbox: `https://sandbox-api.yildizskylab.com`) imaj build'inden (`.github/workflows/ghcr.yml`) ve Dokploy'dan gelir.
- `OAUTH2_ISSUER` aynı zamanda "SkyApp'ten geçiş" sayfasının Keycloak adresidir: sunucu tarafı `${OAUTH2_ISSUER}/sky-handoff/v1/admin/targets` uçlarını çağırır. Ek değişken gerekmez.

### Playground (skylcn-ui dokümantasyonu)

- Docker imajı, `NEXT_PUBLIC_INCLUDE_PLAYGROUND=true` build-arg'ı verilmedikçe skylcn-ui playground'ını içermez (varsayılan `false`): kenar çubuğunda "Playground" girdisi çıkmaz, `/playground` yönlendirilmez, Dockerfile'ın playground aşaması hiç çalışmaz.
- Playground ayrı bir bağımlılık ağacıyla build edilir ve panelle aynı origin'den servis edilir; admin access token'ı o origin'deki JS'e açık olduğu için production imajında kapalıdır (dokümantasyon GitHub Pages'te yayımlanır; [ADR 0055](https://github.com/skylab-kulubu/e-skylab/blob/main/docs/adr/0055-skylcn-ui-is-the-shared-design-system.md)). `.github/workflows/ghcr.yml` bayrağı yalnız sandbox (`main`) build'inde `true` yapar.
- Yerelde imajda denemek için: `docker build --build-arg NEXT_PUBLIC_INCLUDE_PLAYGROUND=true ...` (diğer `NEXT_PUBLIC_*` build-arg'larıyla birlikte).

### Güvenlik başlıkları (CSP)

- `src/proxy.ts` her istekte yeni bir nonce üretir ve Content Security Policy'yi yazar (`src/lib/security/content-security-policy.ts`, Hesap Merkezi'nin kalıbı): yalnız nonce'lu script'ler ve onların yüklediği chunk'lar çalışır (`'strict-dynamic'`), `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`. `connect-src` imajın `NEXT_PUBLIC_*` adreslerinden (core, CMS, GitHub bölümü), CDN'den ve medya deposundan (R2, imzalı yükleme adresleri) oluşur.
- **Varsayılan Report-Only** (`Content-Security-Policy-Report-Only`): tarayıcı engellemez, yalnız raporlar. İhlaller konsola ve `/api/csp-report`'a gider; route her raporu container günlüğüne tek satır `csp-violation {...}` olarak yazar (sorgu dizesi olmadan). Dokploy'da container env'ine `CSP_ENFORCE=true` verilince politika bağlayıcı olur (`Content-Security-Policy`); yeniden build gerekmez, yeniden deploy yeter. Production'da ilk ürün modülü sabitlenmeden önce `CSP_ENFORCE=true` verilmiş olmalıdır.
- `next.config.ts` her yanıta `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` ve `Permissions-Policy` (kamera yalnız panelin kendisine, kapı tarayıcısı için; mikrofon, konum vb. kapalı) ekler; `X-Powered-By` gönderilmez.

## Komutlar

- `pnpm dev`: Geliştirme
- `pnpm build`: Üretim derlemesi (Turbopack)
- `pnpm start`: Üretim sunucusu
- `pnpm lint` (varsa): Lint kontrolü

## Geliştirme Notları

### Next 16.0.1 Uyumları

- App Router + Turbopack.
- `middleware` konvansiyonu depreceated → `proxy` kullanımı önerilir. Uyarı build’i engellemez; daha sonra `src/proxy.ts`’e taşınabilir.

### Dynamic Server Usage (cookies)

- `cookies()` kullanan sayfalar SSG yerine dinamik render edilir. Bu beklenen davranış olup build’i engellemez.
- Gerekirse sayfa başına `export const dynamic = 'force-dynamic'` veya `revalidate = 0` ile netleştirilebilir.

## Kimlik Doğrulama ve Akış

- Login sayfası `/login` oauth yetkilendirme URL’sine otomatik yönlendirir.
- OAuth callback: `GET /api/auth/callback` kodu token’a çevirir ve oturum cookie’lerini yazar, ardından kişinin açmak istediği sayfaya, yoksa `/dashboard`’a yönlendirir.
- Girişten sonra dönülecek sayfa (`src/lib/auth/return-to.ts`): oturumsuz açılan ya da oturumu biten sayfa `/login?returnTo=…` ile girişe gider; `/api/auth/login` bu adresi 10 dakikalık `__Host-oauth_return_to` çerezine yazar, callback oradan okur. Her adım adresi aynı işlevden (`safeReturnTo`) geçirir: yalnız panelin bir sayfası kabul edilir; başka site, API yolu, girişin kendisi ve `%`, `\`, `@`, `:` içeren yol reddedilir. Sorgudan yalnız işlevde adı yazılı görünüm ve süzgeç parametreleri taşınır; arama metni (`q`) ve tanınmayan her parametre düşer, `code` yalnız altı haneli yoklama koduysa kalır. Girişten sonra da korunması gereken yeni bir parametre `KEPT_PARAMS`'a eklenir.
- Oturum ve OAuth giriş çerezleri (`src/lib/auth/session-cookies.ts`, `src/lib/auth/oauth-transaction.ts`): Secure açıkken adlar `__Host-` öneklidir (`__Host-auth_token`, `__Host-refresh_token`, `__Host-session_auth_time`, `__Host-oauth_state`, `__Host-oauth_code_verifier`, `__Host-oauth_return_to`); tarayıcı bunları yalnız bu host’tan, Secure, `Path=/` ve `Domain`’siz kabul eder, böylece yildizskylab.com altındaki başka bir alt alan adı bu çerezleri ekleyemez ya da gölgeleyemez. Secure açıkken öneksiz eski adlar okunmaz. Access token tek çerezde (`__Host-auth_token`) durur; eski ikinci kopya `__Host-access_token` hâlâ okunur (eski imajın yazdığı oturum çalışsın), oturum her yazılışında ve çıkışta silinir.
- Secure kuralı (`authCookieSecure()`, `src/lib/auth/cookie-secure.ts`): `AUTH_COOKIE_SECURE` boş değilse yalnız tam olarak `true` değeri açar; `1`, `TRUE`, `yes` gibi her başka değer Secure’u ve öneki kapatır. Tanımsız ya da boşsa `NODE_ENV === 'production'` belirler: Docker imajı (production ve sandbox) Secure, `next dev` öneksizdir.
- En fazla 12 saatlik giriş (`src/lib/auth/auth-age.ts`, `PANEL_MAX_AUTH_AGE_SECONDS = 43200`): giriş isteği Keycloak'a `max_age=43200` gönderir; callback ID token'ı denetler (`iss`, `aud`/`azp`, `exp`, `auth_time`; biri tutmazsa ya da giriş 12 saatten eskiyse oturum açmaz, `/login?error=stale_authentication`). Panel oturumu `auth_time + 12 sa`'te biter: oturum çerezlerinin ömrü bu ana kadardır, `/api/bff`, `/api/auth/me`, proxy ve sayfalar süresi geçen oturumu kabul etmez. Boşta kalma süresini Keycloak belirler: SSO oturumu boşta düşünce refresh token ölür, sonraki BFF çağrısı 401 alır, çerezler silinir ve sayfa `/login`'e geçer (`src/lib/auth/session-ended.ts`; gizli sekme görünür olunca). Panelin ayrı sayacı yoktur; açık ve görünür bir sayfanın arka plan okumaları (5 dk'da bir yenileme, Kapı ekranının sorguları) oturumu canlı tutar. Keycloak'a ulaşılamazsa BFF 503 verir, oturum kalır. Giriş zamanı çerezi (`__Host-session_auth_time`) yalnız bir ipucudur: access token Keycloak'ın `auth_time`'ını taşıyorsa ikisinden eskisi geçer, her token yenilemesinde de giriş zamanı Keycloak'ın yenileme yanıtındaki ID token'dan okunur (`src/lib/auth/refresh-session.ts`); ID token yoksa ya da giriş eskiyse oturum biter. Bu yüzden yenileme süreyi uzatmaz, çerezi değiştirmek de uzatmaz. Açık ve görünür sekme süre dolunca `/login`'e geçer, oradan Keycloak yeniden giriş ister; gizli sekmeler görünür olunca geçer. Keycloak ile sunucu saatleri arasındaki fark için 60 sn tolerans vardır. Bu sınırdan önce açılmış (giriş zamanı çerezi olmayan) oturumlar bir kez yeniden girişe yönlenir.
- Oturum durumu: `GET /api/auth/me` backend’e token ile gider, kullanıcıyı döner (erişim yoksa cookie temizleme). Token yenilenirken Keycloak'a ulaşılamazsa 503 döner ve oturum kalır; sayfa ağ hatasında ve 5xx'te elindeki kişiyi korur, girişe gitmez.
- Logout: `POST /api/auth/logout` oturum cookie’lerini ve eski öneksiz adları temizler.

## API Katmanı

- Panel bir BFF'dir ([ADR 0058](https://github.com/skylab-kulubu/e-skylab/blob/main/docs/adr/0058-admin-panel-keeps-tokens-on-its-server.md)): tarayıcı core'u ve Forms'u yalnız panelin kendi sunucusundan çağırır, `/api/bff/core/v1/…` ve `/api/bff/forms/api/…` (`src/app/api/bff`, istemci `src/lib/api/core.ts` `bffFetch`). Sunucu httpOnly çerezdeki oturumun access token'ını `Authorization` olarak ekler; süresi dolmuşsa Keycloak'ta yeniler, aynı anda gelen istekler tek yenilemeyi paylaşır (`src/lib/auth/refresh-store.ts`). Token tarayıcı JS'ine ve tarayıcının gördüğü hiçbir yanıta girmez (token veren eski `/api/auth/token` ucu yok); yanıtlar yalnız token'ın kısa özetini taşır (`X-Admin-Token-Tag`, yenilenince sayfa yetkileri yeniden okur). Sunucu `NEXT_PUBLIC_API_URL`'e (yerelde dev proxy üzerinden sandbox'a) gider.
- Yalnız bilinen yollar geçer (`src/lib/bff/upstreams.ts`): core'da `/v1/…` (`/v1/metrics` hariç), Forms'ta panelin çağırdığı dört biçim. İstek başlıklarından yalnız `Accept`, `Accept-Language`, `Content-Type`, `If-Match`, `If-None-Match`, `Idempotency-Key` geçer; tarayıcının çerezi ve `Authorization`'ı geçmez. Gövde akışla geçer (en çok 51 MiB); bir çağrıda 100 sn hiç bayt kıpırdamazsa (yükleme, yanıtın başlaması ya da akışı) kesilir (YARP'ın etkinlik zaman aşımı). Proxy (`src/proxy.ts`) bu yollara karışmaz. BFF'nin kendi hataları (413, 502, 504) sunucu loguna API adı, yöntem ve durumla yazılır, adres ve token yazılmaz.
- Ürün modülleri kendi API'lerini aynı kapıdan çağırır: `/api/bff/skynotify/v1/…` (`src/lib/bff/product.ts`). Panelin token'ı ürüne gitmez; sunucu onu Keycloak'ta yalnız o ürün için geçerli bir token'la değiştirir (Standard Token Exchange, `src/lib/bff/product-tokens.ts`). Ürünün token'ı yalnız sunucunun belleğinde, panel token'ının özetine bağlı durur: başka oturuma verilmez, çıkışta silinir, oturum yenilenince yeniden alınır, aynı anda gelen istekler tek değişimi paylaşır. Kişiden geri alınan bir rol üründe en geç 5 dakika daha geçer.
  - Yalnız modülün ekranlarının çağırdığı yöntem ve yollar geçer (`src/lib/bff/skynotify-shapes.ts`); yeni bir ekran yeni bir uç çağırıyorsa oraya satır eklenir. Ortak başlıklara ek olarak `X-Total-Count` yanıtta geçer. Gövde en çok 4 MiB'dir ve bellekte tutulur: ürün token'ı kabul etmezse (401) çağrı yeni token'la bir kez daha gider.
  - Keycloak token vermezse ya da ürün yanıt vermezse yanıt 502, 503 ya da 504 ve `code: "module_unreachable"` olur; oturum, core ve Forms çağrıları etkilenmez. Yerelde `admin-local` public olduğu için değişim yapamaz, modül bu yanıtı alır.
  - Adres: `SKYNOTIFY_API_URL` (sunucu, `/v1`'siz). Boşsa `NEXT_PUBLIC_API_URL` altındaki `/api/skynotify`.
- CSRF (`src/lib/bff/request-guard.ts`): her çağrıda `X-Admin-Request: 1` zorunlu (başka köken CORS ön isteği olmadan gönderemez, rota CORS yanıtı vermez), `Sec-Fetch-Site` ya yoktur ya `same-origin`'dir (`same-site` de reddedilir, kardeş alt alan adları aynı sitedir), GET dışında `Origin` panelin adresidir. Herkese açık QR görselleri (`<img>`) ve R2'ye doğrudan parça yüklemesi token taşımaz, eskisi gibi doğrudan gider.
- İstisna: "SkyApp'ten geçiş" (`/handoff-targets`) core'a gitmez. Tarayıcı yalnız `/api/handoff-targets` route handler'larını çağırır; bunlar httpOnly çerezdeki yönetici access token'ıyla (süresi dolmuşsa yenileyerek) Keycloak'ın `sky-handoff` yönetim uçlarına gider; bu sayfa token'ı tarayıcıya taşımaz. Yetkiyi Keycloak denetler (realm süper yöneticisi değilse 403 → sayfa gizlenir); menüde yalnız `/ADMIN` grubuna görünür.
- Bazı uçlar form-data / blob ister (örn. QR kod).

## Dağıtım ve Domain

- İmaj: `.github/workflows/ghcr.yml` GHCR'a derler (`Dockerfile`); sandbox ve production imajı ayrı `NEXT_PUBLIC_*` değerleriyle derlenir (adresler iş akışında). Dokploy imajı çeker.
- Adresler: production `https://admin.yildizskylab.com`, sandbox `https://sandbox-admin.yildizskylab.com`.
- `NEXT_PUBLIC_*` değerleri derlemede gömülür; Dokploy'da çalışırken değiştirilemez. Sunucunun core'a gittiği adres de `NEXT_PUBLIC_API_URL`'dir. Öbür adresler:

  | Değişken | Ne işe yarar | Boşsa |
  |---|---|---|
  | `NEXT_PUBLIC_ADMIN_URL` | konsol geçişinde panelin kendi adresi | `https://admin.yildizskylab.com` |
  | `NEXT_PUBLIC_FORMS_ADMIN_URL` | Forms panelinin adresi: konsol geçişi, etkinliğin form bağlantıları | `https://forms.yildizskylab.com/admin` |
  | `NEXT_PUBLIC_MAIL_URL` | SkyNotify panelinin adresi: etkinliğin posta listesi ve yazma ekranı | `https://notify.yildizskylab.com` |
  | `NEXT_PUBLIC_CDN_URL` | yalnız yolu saklanmış görsellerin kökü; CSP'nin görsel kaynağı | `https://cdn.yildizskylab.com` |
  | `NEXT_PUBLIC_SHORT_ORIGIN` | gösterilen kısa bağlantıların kökü | `https://skyl.app` |

  Dockerfile'ın istediği değerler boşken imaj derlenmez. `NEXT_PUBLIC_PANEL_MODULES_DEV` elle yazılmaz: `next.config.ts` onu `PANEL_MODULES_DEV`'den üretir ([Ürün modülleri](#ürün-modülleri)).
- Hesap merkezi bağlantısı `NEXT_PUBLIC_ACCOUNT_URL` ile gelir; sandbox imajında boştur (sandbox'ta hesap merkezi yok), bağlantı gösterilmez. Kulüp sitesinin adresi `NEXT_PUBLIC_SITE_URL`'dir; bir yarışmanın herkese açık tablosu `<site>/yarisma/<slug>` diye bağlanır.

## Kod Standartları

- Paket yönetimi: yalnızca pnpm
- Renkler: yalnızca Tailwind CSS palette; ihtiyaç halinde `tailwind.config.*` ile ekleyin
- Component yapısı: modüler, okunaklı, sorumluluğu net
- Tip güvenliği: Zod + React Hook Form ile formlar, tiplerin uyuşmasına dikkat

## Sorun Giderme

- OAuth callback dönmüyorsa: `OAUTH2_REDIRECT_URI` prod/dev uyumunu ve OAuth client izinli URL’lerini kontrol edin.
- Yerelde tarayıcı konsolunda CORS hatası: API adresleri `http://localhost:3000/sandbox-api` ile başlamalı (bkz. Çevre Değişkenleri).
- 401/403: Cookie’de `__Host-auth_token` (yerel http’de `auth_token`) var mı; backend’da rol/yetki ayarlarını doğrulayın.
- `Dynamic server usage` uyarıları: sayfanın SSG yerine dinamik render edilmesi normal; gerekirse dinamik bayrakları ekleyin.

### Boş grubu silme

Grup kartındaki **Grubu sil**, core'un `group.write` yeteneği varsa görünür.
Onaydan sonra `DELETE /v1/groups/{id}` çağrılır; başarıda Gruplar listesine
dönülür. Üyesi, alt grubu veya bağlı kaydı olan gruplar silinmez. Sistem,
rol ve korunan gruplar core tarafından reddedilir; açıklama açık onay
penceresinde kalır. Üye, rol veya alt grup kendiliğinden silinmez.
Kontrolleri geçen silme girişimi grup kodunu kalıcı olarak ayırır; başarısız
istek aynı grup için yeniden denenebilir. Backend sözleşmesi core-backend
`docs/group-deletion.md` dosyasındadır. Bu arayüz backend DELETE desteğiyle
birlikte yayımlanır; eski backend'e karşı silme başarı sayılmaz.
