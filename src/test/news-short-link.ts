import type { NewsShortLink } from '@/lib/api/news-short-link';

/** core's answer with a News's shared Short link. */
export const SHARED_LINK: NewsShortLink = {
  alias: 'bahar-2',
  shortUrl: 'https://skyl.app/bahar-2',
  url: 'https://yildizskylab.com/haberler/bahar?utm_campaign=bahar',
  channels: [
    { code: 'ig', source: 'instagram' },
    { code: 'wa', source: 'whatsapp' },
    { code: 'in', source: 'linkedin' },
    { code: 'yt', source: 'youtube' },
    { code: 'ma', source: 'email' },
  ],
};
