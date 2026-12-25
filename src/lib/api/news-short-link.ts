import { coreFetch } from './core';

/** The one Short link to a News's page that everyone who shares it uses, whoever opened it. */
export type NewsShortLink = {
  alias: string;
  shortUrl: string;
  /** The page it goes to. */
  url: string;
  /** The code each channel's address ends with (`<shortUrl>/ig`); `source` is its name in the counts. */
  channels?: { code: string; source: string }[];
};

const path = (newsId: string) => `/v1/news/${encodeURIComponent(newsId)}/short-link`;

export const newsShortLinkApi = {
  /** Opens none: 404 `news_no_short_link` while there is none. */
  get: (newsId: string) => coreFetch<NewsShortLink>(path(newsId), { cache: 'no-store' }),
  /** The link there is, or a new one; asked twice, it is the same link. */
  open: (newsId: string) => coreFetch<NewsShortLink>(path(newsId), { method: 'PUT' }),
};

/** The address to share on a channel, by which its clicks are told apart. */
export function channelAddress({ shortUrl, channels }: NewsShortLink, source: string): string {
  const code = channels?.find((channel) => channel.source === source)?.code;
  return code ? `${shortUrl}/${code}` : shortUrl;
}
