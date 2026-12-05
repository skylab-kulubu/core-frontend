/**
 * Oturumu sunucuda sonlandırır, istemci oturum verisini temizler ve giriş sayfasına yönlendirir.
 * Sunucu çıkışı onaylamazsa (ağ hatası ya da başarısız yanıt) oturum çerezleri kalmıştır: sayfa
 * "Çıkış yapılamadı" der, "Çıkış yapıldı" demez.
 */
type LogoutClientOptions = {
  request?: typeof fetch;
  navigate?: (target: string) => void;
};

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
      sessionStorage.removeItem('auth_user');
      const navigate = options.navigate ?? ((target: string) => (window.location.href = target));
      navigate(signedOut ? '/login?logout=1' : '/login?logout=failed');
    }
  }
}
