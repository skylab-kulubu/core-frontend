'use client';

import { Button, Section } from '@skylab-kulubu/skylcn-ui';
import { Copy, Download, Link2 } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { LoadError } from '@/components/chrome/LoadError';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { TextArea } from '@/components/chrome/TextArea';
import { imageUrl } from '@/components/news/NewsMediaFields';
import { AliasHint } from '@/components/urls/AliasHint';
import { saveBlob } from '@/lib/api/exports';
import { mediaApi, type Media } from '@/lib/api/media';
import { newsApi, type NewsPreview } from '@/lib/api/news';
import { publicShortUrl, urlsApi, type ShortUrl } from '@/lib/api/urls';
import { coreProblemMessage } from '@/lib/core-problems';
import { publicMediaUrl } from '@/lib/event-media';
import {
  CAPTION_LIMIT,
  HASHTAG_LIMIT,
  INSTAGRAM_SHAPES,
  aliasOfSlug,
  captionCount,
  captionOf,
  captionProblem,
  instagramTarget,
  linkTo,
  type InstagramShapeKey,
} from '@/lib/instagram';
import { instagramJpeg } from '@/lib/instagram-image';
import { newsProblemMessage } from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useAliasHint } from '@/lib/ui/use-alias-hint';
import { useNotify } from '@/lib/ui/use-notify';
import { useAppCan } from '@/lib/use-app-can';

/** A rest between two saved files: a browser drops some of many saved at once. */
const SAVE_PAUSE_MS = 250;

const NUMBER = new Intl.NumberFormat('tr-TR');

type Picture = { media: Media; alt: string };

/** The live version as its readers get it, and its pictures: the cover, then the gallery. */
async function readNews(
  newsId: string,
): Promise<{ news: NewsPreview; pictures: Picture[]; unread: number }> {
  const news = await newsApi.preview(newsId, 'live');
  const alts = new Map<string, string>();
  for (const image of [...(news.cover ? [news.cover] : []), ...(news.gallery ?? [])]) {
    if (!alts.has(image.mediaId)) alts.set(image.mediaId, image.alt ?? '');
  }
  const read = await Promise.all(
    [...alts].map(async ([id, alt]) => {
      const media = await mediaApi.get(id).catch(() => null);
      return media ? { media, alt } : null;
    }),
  );
  const pictures = read.filter((picture) => picture !== null);
  return { news, pictures, unread: read.length - pictures.length };
}

function ErrorLine({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
      {children}
    </p>
  ) : null;
}

/** Copies a text; when the browser refuses, the field holding it is selected instead. */
function useCopy() {
  const notify = useNotify();
  const [error, setError] = useState<string | null>(null);
  const copy = async (
    text: string,
    field: HTMLInputElement | HTMLTextAreaElement | null,
    done: string,
  ): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      setError(null);
      notify.success(done);
      return true;
    } catch {
      field?.focus();
      field?.select();
      setError('Kopyalanamadı; seçili metni kendin kopyala.');
      return false;
    }
  };
  return { copy, error };
}

function Pictures({
  slug,
  pictures,
  unread,
}: {
  slug: string;
  pictures: Picture[];
  unread: number;
}) {
  const shapeId = useId();
  const [shapeKey, setShapeKey] = useState<InstagramShapeKey>('portrait');
  // Which picture is being made; one at a time, so a phone holds one large picture at once
  const [making, setMaking] = useState<number | null>(null);
  const [saving, setSaving] = useState<'all' | number | null>(null);
  const [failed, setFailed] = useState<number[]>([]);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const shape = INSTAGRAM_SHAPES[shapeKey];

  async function save(which: 'all' | number) {
    if (saving !== null) return;
    setSaving(which);
    setFailed([]);
    const indexes = which === 'all' ? pictures.map((_, index) => index) : [which];
    const missed: number[] = [];
    for (const [turn, index] of indexes.entries()) {
      if (turn) await new Promise((resolve) => window.setTimeout(resolve, SAVE_PAUSE_MS));
      if (left.current) return;
      setMaking(index);
      const { media } = pictures[index];
      try {
        const jpeg = await instagramJpeg(
          [publicMediaUrl(media.url), imageUrl(media, 'page')],
          shape,
        );
        if (left.current) return;
        saveBlob(jpeg, `${slug}-${index + 1}-${shape.width}x${shape.height}.jpg`);
      } catch {
        missed.push(index);
      }
    }
    setMaking(null);
    setSaving(null);
    setFailed(missed);
  }

  const missing = unread ? <ErrorLine>{`${unread} görsel okunamadı.`}</ErrorLine> : null;
  if (!pictures.length) {
    return (
      missing ?? (
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>Bu kayıtta görsel yok.</p>
      )
    );
  }
  return (
    <div className="space-y-3">
      {missing}
      <label htmlFor={shapeId} className="block space-y-1">
        <FieldLabel>Biçim</FieldLabel>
        <Select
          id={shapeId}
          value={shapeKey}
          disabled={saving !== null}
          onChange={(event) => setShapeKey(event.target.value as InstagramShapeKey)}
        >
          {Object.entries(INSTAGRAM_SHAPES).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {pictures.map(({ media, alt }, index) => (
          <li key={media.id} className="min-w-0 space-y-1.5">
            {/* Cut from the middle on white, as the file is */}
            <img
              src={imageUrl(media)}
              alt={alt || `${index + 1}. görsel`}
              loading="lazy"
              style={{ aspectRatio: `${shape.width} / ${shape.height}` }}
              className="border-border-subtle w-full rounded-md border bg-white object-cover"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={`w-full ${BUTTON_TEXT}`}
              aria-label={`İndir: ${index + 1}. görsel`}
              pending={saving === index}
              disabled={saving !== null && saving !== index}
              onClick={() => void save(index)}
            >
              <Download aria-hidden />
              İndir
            </Button>
          </li>
        ))}
      </ul>
      {pictures.length > 1 ? (
        <Button
          type="button"
          variant="outline"
          className={BUTTON_TEXT}
          pending={saving === 'all'}
          disabled={saving !== null && saving !== 'all'}
          onClick={() => void save('all')}
        >
          <Download aria-hidden />
          Hepsini indir
        </Button>
      ) : null}
      <p aria-live="polite" className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
        {making === null ? '' : `${making + 1}. görsel hazırlanıyor…`}
      </p>
      <ErrorLine>
        {failed.length
          ? `Hazırlanamadı: ${failed.map((index) => `${index + 1}.`).join(', ')} görsel. Yeniden dene.`
          : null}
      </ErrorLine>
    </div>
  );
}

function Caption({
  initial,
  onUnsaved,
}: {
  initial: string;
  onUnsaved: (unsaved: boolean) => void;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial);
  const [kept, setKept] = useState(initial);
  const { copy, error } = useCopy();
  const problem = captionProblem(text);
  const { length, hashtags } = captionCount(text);
  const unsaved = text !== kept;
  useEffect(() => {
    onUnsaved(unsaved);
  }, [unsaved, onUnsaved]);
  return (
    <div ref={(node) => void (field.current = node?.querySelector('textarea') ?? null)}>
      <div className="space-y-1.5">
        <label htmlFor={id}>
          <FieldLabel>Gönderi metni</FieldLabel>
        </label>
        <TextArea
          id={id}
          rows={8}
          value={text}
          aria-invalid={problem ? true : undefined}
          aria-describedby={`${id}-count ${id}-problem`}
          onChange={(event) => setText(event.target.value)}
        />
        <p id={`${id}-count`} className={`text-subtle-foreground tabular-nums ${TEXT_SECONDARY}`}>
          {NUMBER.format(length)}/{NUMBER.format(CAPTION_LIMIT)} karakter · {hashtags}/
          {HASHTAG_LIMIT} etiket
        </p>
        <p id={`${id}-problem`} aria-live="polite" className={`text-destructive ${TEXT_SECONDARY}`}>
          {problem}
        </p>
        <Button
          type="button"
          variant="outline"
          className={BUTTON_TEXT}
          disabled={!text.trim() || Boolean(problem)}
          onClick={async () => {
            if (await copy(text, field.current, 'Metin kopyalandı')) setKept(text);
          }}
        >
          <Copy aria-hidden />
          Metni kopyala
        </Button>
        <ErrorLine>{error}</ErrorLine>
      </div>
    </div>
  );
}

/** An address to copy, whole in a field so it can also be selected by hand. */
function Address({ label, value, focus }: { label: string; value: string; focus?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const { copy, error } = useCopy();
  const input = () => box.current?.querySelector('input') ?? null;
  // The form it replaced had the focus
  useEffect(() => {
    if (focus) box.current?.querySelector('input')?.focus();
  }, [focus]);
  return (
    <div ref={box} className="space-y-1.5">
      <label className="block space-y-1">
        <FieldLabel>{label}</FieldLabel>
        <Field readOnly value={value} onFocus={(event) => event.currentTarget.select()} />
      </label>
      <Button
        type="button"
        variant="outline"
        className={BUTTON_TEXT}
        onClick={() => void copy(value, input(), 'Link kopyalandı')}
      >
        <Copy aria-hidden />
        Linki kopyala
      </Button>
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}

/**
 * The News's Short link for Instagram. One made before is shown again, never a second one; who
 * may not make one gets the page's own tagged address.
 */
function InstagramLink({ target, slug }: { target: string; slug: string }) {
  const can = useAppCan(false);
  const mayCreate = can('url.create');
  const readsAll = can('url.moderate');
  const readsOwn = can('url.listMine');
  const notify = useNotify();
  const hintId = useId();
  const [link, setLink] = useState<ShortUrl | null>(null);
  const [state, setState] = useState<'reading' | 'ready' | 'failed'>('reading');
  const [alias, setAlias] = useState(() => aliasOfSlug(slug));
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const busy = useRef(false);
  const [made, setMade] = useState(false);
  // Nothing to check before the look for an earlier link ends, nor once there is one
  const hint = useAliasHint(state === 'ready' && !link && mayCreate ? alias : '', 'create');

  const find = useCallback(async (): Promise<ShortUrl | null> => {
    if (!readsAll && !readsOwn) return null;
    return linkTo((await (readsAll ? urlsApi.listAll() : urlsApi.listMine())) ?? [], target);
  }, [readsAll, readsOwn, target]);

  const read = useCallback(async () => {
    try {
      const found = await find();
      setLink(found);
      setState('ready');
    } catch {
      setState('failed');
    }
  }, [find]);
  useEffect(() => {
    void read();
  }, [read]);

  async function create() {
    if (busy.current) return;
    busy.current = true;
    setCreating(true);
    setError(null);
    try {
      let next: ShortUrl | null;
      try {
        next = (await find()) ?? (await urlsApi.create({ url: target, alias: alias.trim() }));
      } catch (err) {
        // The answer may be lost, or another tab was first: the link may be there all the same
        next = await find().catch(() => null);
        if (!next) throw err;
      }
      setLink(next);
      setMade(true);
      notify.success('Kısa link hazır');
    } catch (err) {
      setError(
        coreProblemMessage(err, 'Kısa link oluşturulamadı', {
          409: 'Bu kısa ad alınmış; başka bir ad seç.',
        }),
      );
    } finally {
      busy.current = false;
      setCreating(false);
    }
  }

  if (link) return <Address label="Kısa link" value={publicShortUrl(link.alias)} focus={made} />;
  if (state === 'reading') {
    return <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Kısa link aranıyor…</p>;
  }
  if (!mayCreate) {
    return (
      <div className="space-y-2">
        <Address label="Sayfa adresi" value={target} />
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          Kısa link oluşturma yetkin yok.
        </p>
      </div>
    );
  }
  if (state === 'failed') return <LoadError title="Kısa linkler okunamadı" onRetry={read} />;
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (alias.trim() && !hint?.blocks) void create();
      }}
    >
      <label className="block space-y-1">
        <FieldLabel>Kısa ad</FieldLabel>
        <Field
          value={alias}
          maxLength={64}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={hintId}
          onChange={(event) => {
            setAlias(event.target.value);
            setError(null);
          }}
        />
      </label>
      <AliasHint id={hintId} hint={hint} />
      {hint?.blocks && alias.trim() === aliasOfSlug(slug) ? (
        // Never the address itself: core counts a deleted link's name and an old one as taken too
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>Başka bir ad yaz.</p>
      ) : null}
      <SaveButton pending={creating} disabled={!alias.trim() || hint?.blocks}>
        <Link2 aria-hidden />
        Kısa link oluştur
      </SaveButton>
      <ErrorLine>{error}</ErrorLine>
    </form>
  );
}

function Contents({
  newsId,
  onUnsaved,
}: {
  newsId: string;
  onUnsaved: (unsaved: boolean) => void;
}) {
  const [read, setRead] = useState<Awaited<ReturnType<typeof readNews>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRead(await readNews(newsId));
      setError(null);
    } catch (err) {
      setError(newsProblemMessage(err, 'Kayıt yüklenemedi'));
    }
  }, [newsId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <LoadError title={error} onRetry={load} />;
  if (!read) {
    return (
      <p role="status" className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
        Yükleniyor…
      </p>
    );
  }
  const { news, pictures, unread } = read;
  return (
    <div className="space-y-6">
      <Section title="Görseller" level={3}>
        <div className="pt-3">
          <Pictures slug={news.slug} pictures={pictures} unread={unread} />
        </div>
      </Section>
      <Section title="Metin" level={3}>
        <div className="pt-3">
          <Caption initial={captionOf(news)} onUnsaved={onUnsaved} />
        </div>
      </Section>
      <Section title="Link" level={3}>
        <div className="pt-3">
          {news.canonicalUrl ? (
            <InstagramLink
              target={instagramTarget(news.canonicalUrl, news.slug)}
              slug={news.slug}
            />
          ) : (
            <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
              Bu kaydın web sayfası yok.
            </p>
          )}
        </div>
      </Section>
    </div>
  );
}

/**
 * "Instagram için hazırla" on a live News: its pictures cut for the feed, a text to copy and a
 * Short link to its page. Nothing is sent to Instagram; the person posts it.
 */
export function NewsInstagramDrawer({
  newsId,
  open,
  onClose,
}: {
  newsId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [unsaved, setUnsaved] = useState(false);
  return (
    <Drawer
      open={open}
      onClose={() => {
        setUnsaved(false);
        onClose();
      }}
      title="Instagram için hazırla"
      dirty={unsaved}
    >
      <Contents newsId={newsId} onUnsaved={setUnsaved} />
    </Drawer>
  );
}
