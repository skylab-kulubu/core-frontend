'use client';

import { Link2 } from 'lucide-react';
import { useState } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Address, ErrorLine } from '@/components/news/CopyAddress';
import { ProblemError } from '@/lib/api/core';
import { channelAddress, type NewsShortLink } from '@/lib/api/news-short-link';
import { newsProblemMessage } from '@/lib/news-ui';
import { sourceLabel } from '@/lib/short-link-list';

const REFUSALS: Record<string, string> = {
  news_short_link_not_allowed: 'Kısa link oluşturma yetkin yok.',
  news_no_page: 'Bu kaydın web sayfası yok.',
};

/** Opens the News's shared Short link; core names it. */
export function OpenShortLink({ open }: { open: () => Promise<void> }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <SaveButton
        type="button"
        pending={opening}
        onClick={async () => {
          setOpening(true);
          setError(null);
          try {
            await open();
          } catch (err) {
            setError(
              (err instanceof ProblemError && REFUSALS[err.code ?? '']) ||
                newsProblemMessage(err, 'Kısa link oluşturulamadı'),
            );
            setOpening(false);
          }
        }}
      >
        <Link2 aria-hidden />
        Kısa link oluştur
      </SaveButton>
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}

/** The shared Short link's address for the channel it is about to be sent on. */
export function ChannelLink({ link, focus }: { link: NewsShortLink; focus?: boolean }) {
  const channels = link.channels ?? [];
  const [source, setSource] = useState(channels[0]?.source ?? '');
  return (
    <div className="max-w-md space-y-3">
      {channels.length ? (
        <label className="block space-y-1">
          <FieldLabel>Paylaşacağın kanal</FieldLabel>
          <Select value={source} onChange={(event) => setSource(event.target.value)}>
            {channels.map((channel) => (
              <option key={channel.code} value={channel.source}>
                {sourceLabel(channel.source)}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <Address label="Adres" value={channelAddress(link, source)} focus={focus} />
    </div>
  );
}
