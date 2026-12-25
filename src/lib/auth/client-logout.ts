/**
 * Oturumu sunucuda sonlandırır, istemci oturum verisini temizler ve giriş sayfasına yönlendirir.
 * Sunucu çıkışı onaylamazsa (ağ hatası ya da başarısız yanıt) oturum çerezleri kalmıştır: sayfa
 * "Çıkış yapılamadı" der, "Çıkış yapıldı" demez.
 */
type LogoutClientOptions = {
  request?: typeof fetch;
  navigate?: (target: string) => void;
};

/**
 * Unsaved work of the panel itself, which a sign-out does not throw away: event drafts
 * (lib/event-draft) and uploads to go on with (lib/uploads/direct-upload). Written out here, so
 * the sign-in page does not load the event editor for a name.
 */
const KEPT = ['superadmin:eventDraft:', 'skylab.upload:'];

/**
 * Clears the tab's storage but for KEPT. A module writes there under names the panel does not
 * know, such as the address last searched for, and the next person must not find them.
 */
function clearTabStorage() {
  const keys = Array.from({ length: sessionStorage.length }, (_, at) => sessionStorage.key(at)!);
  for (const key of keys) {
    if (!KEPT.some((prefix) => key.startsWith(prefix))) sessionStorage.removeItem(key);
  }
}

export async function performClientLogout(options: LogoutClientOptions = {}): Promise<void> {
  const request = options.request ?? fetch;
  let signedOut = false;
  try {
    const response = await request('/api/auth/logout', { method: 'POST', credentials: 'include' });
    signedOut = response.ok;
  } catch (error) {
    console.error('Logout error:', error);
  } finally {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user');
      clearTabStorage();
      const navigate = options.navigate ?? ((target: string) => (window.location.href = target));
      navigate(signedOut ? '/login?logout=1' : '/login?logout=failed');
    }
  }
}
