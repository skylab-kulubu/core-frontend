import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useCallback, useState } from 'react';
import { CompetitionAwards } from '@/components/scheduling/CompetitionAwards';
import type { Award } from '@/lib/api/competition-awards';
import { competitionsApi, type Competition, type ResultRow } from '@/lib/api/competitions';
import { clearCoreReads } from '@/lib/api/core-read-cache';
import { AWARD_TEMPLATE_ID } from '@/lib/certificate-layout';
import { awardCertificatesCore } from '@/test/award-certificates-core';

/**
 * The Award certificates against a stand-in core that keeps what it was asked and does its work
 * when told: what is said before a mail goes to people, that a repeated request sends none twice,
 * and that the page shows what core has after every write.
 */

const COMPETITION: Competition = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'both',
  teamMin: null,
  teamMax: null,
  status: 'closed',
  stages: [],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  can: { publish: true },
};
const award = (id: string, title: string, rank: number): Award => ({
  id,
  title,
  kind: 'rank_range',
  rankFrom: rank,
  rankTo: rank,
  position: rank,
  recipients: [],
  published: true,
  createdAt: '',
  updatedAt: '',
});
const FIRST = award('a1', 'Birincilik', 1);
const SECOND = award('a2', 'İkincilik', 2);
const member = (ticketId: string, displayName: string) => ({
  ticketId,
  ticketType: 'REGISTERED',
  displayName,
});
const entrant = (id: string, displayName: string, members: ReturnType<typeof member>[]) => ({
  id,
  competitionId: 'c1',
  status: 'active',
  displayName,
  members,
  createdAt: '',
});
const ADA = member('t-ada', 'Ada Lovelace');
const GRACE = member('t-grace', 'Grace Hopper');
const LINUS = member('t-linus', 'Linus Torvalds');
/** A team of two that came first and a person that came second. */
const ENTRANTS = [entrant('n1', 'Kediler', [ADA, GRACE]), entrant('n2', 'Linus Torvalds', [LINUS])];
const row = (entrantId: string, rank: number, awards: Award[]): ResultRow => ({
  rank,
  entrantId,
  displayName: ENTRANTS.find((one) => one.id === entrantId)!.displayName,
  nameState: 'shown',
  ...(entrantId === 'n1'
    ? { members: [ADA, GRACE].map((one) => ({ ...one, nameState: 'shown' })) }
    : {}),
  score: 50,
  rawScore: 50,
  awards: awards.map(({ id, title }) => ({ id, title })),
});
const RESULT = [row('n1', 1, [FIRST]), row('n2', 2, [SECOND])];

const CLUB_AWARD = {
  id: AWARD_TEMPLATE_ID,
  name: 'SKY LAB Varsayılan Derece Sertifikası',
  ownerTeam: '',
  system: true,
  kinds: ['recipientName', 'awardTitle'],
};
const GOLD_ONE = {
  id: 'altin',
  name: 'Altın çerçeve',
  ownerTeam: 'GECEKODU',
  system: false,
  kinds: ['recipientName', 'awardTitle', 'rank'],
};
const PLAIN_ONE = {
  id: 'katilim',
  name: 'Katılım',
  ownerTeam: 'GECEKODU',
  system: false,
  kinds: ['recipientName'],
};

type Core = ReturnType<typeof awardCertificatesCore>;
type CoreOptions = Partial<Parameters<typeof awardCertificatesCore>[0]>;
let core: Core;
let asked: string[];
/** What becomes of the next answer to a write: core did it, but the page hears nothing. */
let lose: number;
/** Writes that never reach core. */
let unsent: number;
/** The Idempotency-Key of each mail asked for again. */
let mailKeys: (string | null)[];
/** Keeps the answers to writes back until it is settled. */
let held: Promise<void> | undefined;
/** Reads that do not come through. */
let unread: RegExp | null;

const posts = (part: string) => asked.filter((one) => one.startsWith('POST') && one.includes(part));

beforeEach(() => {
  clearCoreReads();
  asked = [];
  lose = 0;
  unsent = 0;
  mailKeys = [];
  held = undefined;
  unread = null;
  global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url).replace(/^.*?(\/v1\/)/, '$1');
    const method = init?.method ?? 'GET';
    asked.push(`${method} ${path}`);
    if (method === 'GET' && unread?.test(path)) throw new TypeError('Failed to fetch');
    if (path.endsWith('/mail/resend'))
      mailKeys.push(new Headers(init?.headers).get('Idempotency-Key'));
    if (method !== 'GET' && unsent > 0) {
      unsent -= 1;
      throw new TypeError('Failed to fetch');
    }
    const { status, body } = core.answer(
      method,
      path,
      init?.body ? JSON.parse(String(init.body)) : undefined,
    ) ?? { status: 404, body: { status: 404, title: 'Not Found' } };
    if (method !== 'GET') await held;
    if (method !== 'GET' && lose > 0) {
      lose -= 1;
      throw new TypeError('Failed to fetch');
    }
    return {
      ok: status < 400,
      status,
      headers: { get: () => null },
      text: async () => (body === undefined ? '' : JSON.stringify(body)),
    } as unknown as Response;
  }) as typeof fetch;
});

/** The awards as the competition's page mounts them: it reads the competition again when told. */
function Page({ rights }: { rights: { bindTemplate: boolean; revoke: boolean } }) {
  const [competition, setCompetition] = useState<Competition>(
    () => core.answer('GET', '/v1/competitions/c1')!.body as Competition,
  );
  const again = useCallback(async () => setCompetition(await competitionsApi.get('c1')), []);
  return (
    <>
      <p>Sayfa: sürüm {competition.latestResult?.version ?? 0}</p>
      <CompetitionAwards
        competition={competition}
        board={null}
        canManage={Boolean(competition.can?.publish)}
        certificateRights={rights}
        nameOf={(id) => id}
        onChanged={again}
      />
    </>
  );
}
function show(
  options: CoreOptions = {},
  rights = { bindTemplate: true, revoke: true },
  prepare?: () => void,
) {
  core = awardCertificatesCore({
    competition: COMPETITION,
    awards: [FIRST, SECOND],
    entrants: ENTRANTS,
    rows: RESULT,
    ...options,
  });
  prepare?.();
  return { user: userEvent.setup(), ...render(<Page rights={rights} />) };
}
/** As show, over certificates that were issued and mailed already. */
const showIssued = (options: CoreOptions = {}, rights?: Parameters<typeof show>[1]) =>
  show(options, rights, () => {
    core.issue();
    core.work();
    core.post();
  });

type User = ReturnType<typeof userEvent.setup>;
const card = async () =>
  (await screen.findByText('Derece sertifikaları')).closest('div[tabindex]') as HTMLElement;
const press = async (user: User, name: string) =>
  user.click(await screen.findByRole('button', { name }));
const question = () => screen.findByRole('alertdialog');
const agree = async (user: User, name: string) =>
  user.click(within(await question()).getByRole('button', { name }));
const templates = () => screen.findByRole('list', { name: 'Sertifika şablonları' });
/** The certificates' rows, opened. */
async function rowsOf(user: User) {
  const region = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
  const show = within(region).queryByRole('button', { name: 'Göster' });
  if (show) await user.click(show);
  return within(region).getAllByRole('listitem');
}
const rowMenu = async (user: User, who: string, item: string) => {
  await rowsOf(user);
  await user.click(screen.getByRole('button', { name: `${who}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
};

describe('asking for the certificates', () => {
  it('says how many people get how many first, and then what was done', async () => {
    const { user } = show();
    await press(user, 'Üret ve gönder…');
    expect(await question()).toHaveTextContent(
      'En çok 3 kişiye 3 sertifika üretilir ve e-postayla gönderilir.',
    );
    expect(posts('')).toEqual([]);
    core.hideAddress('t-grace');
    await agree(user, 'Üret ve gönder');
    const did = await screen.findByRole('list', { name: 'Gönderimin sonucu' });
    expect(did).toHaveTextContent('2 sertifika sıraya alındı.');
    expect(did).toHaveTextContent('1 sertifika verilemedi');
    expect(await card()).toHaveTextContent('0 geçerli · 2 hazırlanıyor');
    const [first, second] = within(await templates()).getAllByRole('listitem');
    expect(first).toHaveTextContent('1 hazırlanıyor');
    expect(second).toHaveTextContent('1 hazırlanıyor');
  });

  it('counts a person of two awards once, with a certificate for each', async () => {
    const { user } = show({ rows: [row('n2', 1, [FIRST, SECOND])] });
    await press(user, 'Üret ve gönder…');
    expect(await question()).toHaveTextContent('En çok 1 kişiye 2 sertifika üretilir');
  });

  it('says that the mails wait while they are off', async () => {
    const { user } = show({ mailOn: false });
    await press(user, 'Üret ve gönder…');
    expect(await question()).toHaveTextContent('En çok 3 kişiye 3 sertifika üretilir.');
    expect(await question()).toHaveTextContent('Posta kapalı: e-postalar sırada bekler');
    expect(await question()).not.toHaveTextContent('e-postayla gönderilir');
  });

  it('goes by what core has at the press, not by the page', async () => {
    const { user } = show();
    await screen.findByRole('button', { name: 'Üret ve gönder…' });
    core.switchMail(false);
    core.publish([row('n2', 1, [FIRST])]);
    await press(user, 'Üret ve gönder…');
    expect(await question()).toHaveTextContent('Sürüm 2 için');
    expect(await question()).toHaveTextContent('En çok 1 kişiye 1 sertifika üretilir.');
    expect(await question()).toHaveTextContent('Posta kapalı');
    await waitFor(() => expect(screen.getByText('Sayfa: sürüm 2')).toBeInTheDocument());
  });

  it('asks nothing when it could not count, and says so', async () => {
    const { user } = show();
    await screen.findByRole('button', { name: 'Üret ve gönder…' });
    unread = /certificates$/;
    await press(user, 'Üret ve gönder…');
    expect(await screen.findByText(/hiçbir şey gönderilmedi/)).toHaveAttribute('role', 'alert');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(posts('')).toEqual([]);
  });

  it('mails nobody twice after a double press and a lost answer', async () => {
    const { user } = show();
    await press(user, 'Üret ve gönder…');
    lose = 1;
    let letGo = () => {};
    held = new Promise((settled) => (letGo = settled));
    await user.dblClick(within(await question()).getByRole('button', { name: 'Üret ve gönder' }));
    letGo();
    expect(await within(await question()).findByRole('alert')).toHaveTextContent(
      'Yeniden denersen kimseye ikinci kez gönderilmez.',
    );
    expect(posts('/results/1/certificates')).toHaveLength(1);
    // It had gone through, and is all done before the second try
    core.work();
    core.post();
    await agree(user, 'Üret ve gönder');
    expect(await screen.findByRole('list', { name: 'Gönderimin sonucu' })).toHaveTextContent(
      '3 sertifika değişmedi; yeniden gönderilmedi.',
    );
    core.work();
    core.post();
    expect(posts('/results/1/certificates')).toHaveLength(2);
    expect([...core.mailed].sort()).toEqual(['t-ada', 't-grace', 't-linus']);
    expect(await card()).toHaveTextContent('3 geçerli');
  });

  it('counts who has another name now, whose certificate core makes anew', async () => {
    const { user } = showIssued();
    await screen.findByRole('button', { name: 'Eksikleri gönder…' });
    core.rename('t-ada', 'Ada King');
    await press(user, 'Eksikleri gönder…');
    expect(await question()).toHaveTextContent(
      'En çok 1 kişiye 1 sertifika üretilir ve e-postayla gönderilir.',
    );
    await agree(user, 'Üret ve gönder');
    expect(await screen.findByRole('list', { name: 'Gönderimin sonucu' })).toHaveTextContent(
      '1 sertifika sıraya alındı.',
    );
  });

  it('counts the missing one while that of somebody renamed is being made', async () => {
    const { user } = show({}, undefined, () => {
      core.hideAddress('t-linus');
      core.issue();
      core.work();
      core.post();
      core.rename('t-ada', 'Ada King');
      core.issue();
    });
    await press(user, 'Eksikleri gönder…');
    expect(await question()).toHaveTextContent('En çok 1 kişiye 1 sertifika üretilir');
    expect(await question()).toHaveTextContent('Hazırlanmakta olan 1 sertifika ikinci kez');
  });

  it('asks again for the missing ones and the failed mails alone', async () => {
    const { user } = show({}, undefined, () => {
      core.hideAddress('t-grace');
      core.issue();
      core.work();
      core.post(['t-linus']);
    });
    const [, second] = within(await templates()).getAllByRole('listitem');
    expect(second).toHaveTextContent('1 geçerli · posta: 1 gönderilemedi');
    await press(user, 'Eksikleri gönder…');
    expect(await question()).toHaveTextContent('En çok 1 kişiye 1 sertifika üretilir');
    expect(await question()).toHaveTextContent('Gidemeyen 1 posta yeniden gönderilir.');
    await agree(user, 'Üret ve gönder');
    const did = await screen.findByRole('list', { name: 'Gönderimin sonucu' });
    expect(did).toHaveTextContent('1 posta yeniden sıraya alındı.');
    core.post();
    expect([...core.mailed].sort()).toEqual(['t-ada', 't-linus']);
  });

  it('names whose certificate could not be made, and why', async () => {
    const { user } = show({}, undefined, () => {
      core.breakTicket('t-linus', 'dependency_not_found');
      core.issue();
      core.work();
    });
    const failed = await screen.findByRole('list', { name: 'Üretilemeyen sertifikalar' });
    expect(failed).toHaveTextContent('Linus Torvalds');
    expect(failed).toHaveTextContent('İkincilik · Bileti iptal edilmiş ya da kaydı silinmiş');
    expect(await card()).toHaveTextContent('1 sertifika üretilemedi.');
    core.breakTicket('t-linus');
    await press(user, 'Eksikleri gönder…');
    await agree(user, 'Üret ve gönder');
    await waitFor(() => expect(failed).not.toBeInTheDocument());
  });
});

describe('one certificate', () => {
  it('is given anew once, though the answer was lost and it was tried again', async () => {
    const { user } = showIssued();
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    expect(await question()).toHaveTextContent('Eskisi iptal edilir.');
    expect(await question()).toHaveTextContent('Kişiye yeniden e-posta gider.');
    lose = 1;
    await agree(user, 'Yeniden ver');
    expect(await within(await question()).findByRole('alert')).toHaveTextContent('Yanıt gelmedi');
    core.work();
    core.post();
    await agree(user, 'Yeniden ver');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(posts('/reissue')).toHaveLength(1);
    core.work();
    core.post();
    expect(core.mailed.filter((one) => one === 't-linus')).toHaveLength(2);
    const rows = (await rowsOf(user)).map((one) => one.textContent);
    expect(rows.filter((one) => one!.includes('Linus') && one!.includes('Yenisi verildi'))).toEqual(
      [expect.stringContaining('İkincilik')],
    );
    // The one it took the place of offers nothing any more
    expect(screen.getAllByRole('button', { name: /^Linus Torvalds.*eylemler$/ })).toHaveLength(1);
  });

  it('is not given anew from a page that shows it as it was', async () => {
    const { user } = showIssued();
    await rowsOf(user);
    core.write('S3', 'reissue');
    core.work();
    core.post();
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    await agree(user, 'Yeniden ver');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(posts('/reissue')).toEqual([]);
    expect(core.mailed.filter((one) => one === 't-linus')).toHaveLength(2);
  });

  it('is not said to be given anew when the new one was revoked since', async () => {
    const { user } = showIssued();
    await rowsOf(user);
    core.write('S3', 'reissue');
    core.work();
    core.write('S4', 'revoke');
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    await agree(user, 'Yeniden ver');
    expect(await within(await question()).findByRole('alert')).toHaveTextContent(
      'bu arada iptal edilmiş',
    );
    expect(posts('/reissue')).toEqual([]);
  });

  it('is given anew once when somebody else asked just before', async () => {
    const { user } = showIssued();
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    // Between the page's read and its request
    const answer = core.answer;
    core.answer = (method, path, body) => {
      if (path.endsWith('/reissue')) {
        core.write('S3', 'reissue');
        core.work();
      }
      return answer(method, path, body);
    };
    await agree(user, 'Yeniden ver');
    expect(
      await screen.findByText('Linus Torvalds: daha yeni bir sertifikası var, listeye bak'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    core.work();
    expect(core.certificates().filter((one) => one.ticketId === 't-linus')).toHaveLength(2);
  });

  it('is not given anew when what core has cannot be read', async () => {
    const { user } = showIssued();
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    unread = /certificates$/;
    await agree(user, 'Yeniden ver');
    expect(await within(await question()).findByRole('alert')).toHaveTextContent(
      'son hâli okunamadı; işlem yapılmadı',
    );
    expect(posts('/reissue')).toEqual([]);
  });

  it('says that its new one is on the way already, and that somebody revoked it', async () => {
    const { user } = showIssued();
    core.write('S3', 'reissue');
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    await agree(user, 'Yeniden ver');
    expect(
      await screen.findByText('Linus Torvalds: yeni sertifikası zaten hazırlanıyor'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await rowMenu(user, 'Ada Lovelace, Birincilik', 'Yeniden ver…');
    core.write('S1', 'revoke');
    await agree(user, 'Yeniden ver');
    expect(await within(await question()).findByRole('alert')).toHaveTextContent(
      'bu arada iptal edilmiş',
    );
    expect(posts('/S1/reissue')).toEqual([]);
  });

  it('is revoked, stays so, and comes back when given anew', async () => {
    const { user } = showIssued();
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'İptal et…');
    expect(await question()).toHaveTextContent(
      'Kişiye iptal bildirimi gidebilir; 10 dakika içinde yeniden verirsen gitmez.',
    );
    expect(await question()).toHaveTextContent('gerekirse satırından Yeniden ver.');
    await agree(user, 'Sertifikayı iptal et');
    await waitFor(() => expect(core.certificates()[2].status).toBe('revoked'));
    expect(await card()).toHaveTextContent('2 geçerli · 1 iptal');
    await press(user, 'Eksikleri gönder…');
    expect(await question()).toHaveTextContent('Elle iptal edilenler verilmez.');
    await agree(user, 'Üret ve gönder');
    expect(await screen.findByRole('list', { name: 'Gönderimin sonucu' })).toHaveTextContent(
      '1 sertifika elle iptal edildiği için yeniden verilmedi.',
    );
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Yeniden ver…');
    expect(await question()).not.toHaveTextContent('Eskisi iptal edilir.');
    await agree(user, 'Yeniden ver');
    await waitFor(() => expect(posts('/reissue')).toHaveLength(1));
    // What the earlier request did says nothing of this one
    expect(screen.queryByRole('list', { name: 'Gönderimin sonucu' })).not.toBeInTheDocument();
  });

  it('takes the reissue that waits with it when revoked', async () => {
    const { user } = showIssued();
    core.write('S3', 'reissue');
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'İptal et…');
    expect(await question()).toHaveTextContent('Yeniden verilmesi sıradaysa o da iptal olur.');
    await agree(user, 'Sertifikayı iptal et');
    await waitFor(() => expect(core.certificates()[2].status).toBe('revoked'));
    core.work();
    expect(core.certificates()).toHaveLength(3);
  });

  it('is revoked without a word of a reissue by who may not issue', async () => {
    const { user } = showIssued(
      { reader: { read: true, revoke: true } },
      { bindTemplate: false, revoke: true },
    );
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'İptal et…');
    expect(await question()).toHaveTextContent('Kişiye iptal bildirimi gidebilir.');
    expect(await question()).not.toHaveTextContent(/yeniden verirsen|satırından/);
  });

  it('is mailed again once, though the answer was lost', async () => {
    const { user } = showIssued();
    await rowMenu(user, 'Linus Torvalds, İkincilik', 'Postayı yeniden gönder…');
    lose = 1;
    await agree(user, 'Postayı gönder');
    await within(await question()).findByRole('alert');
    core.post();
    await agree(user, 'Postayı gönder');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    core.post();
    expect(posts('/mail/resend')).toHaveLength(1);
    expect(core.mailed.filter((one) => one === 't-linus')).toHaveLength(2);
  });

  it('keeps the key of the mail over a retry, not over a new question', async () => {
    const { user } = showIssued();
    const ask = () => rowMenu(user, 'Linus Torvalds, İkincilik', 'Postayı yeniden gönder…');
    await ask();
    unsent = 2;
    await agree(user, 'Postayı gönder');
    await within(await question()).findByRole('alert');
    await agree(user, 'Postayı gönder');
    await waitFor(() => expect(mailKeys).toHaveLength(2));
    await within(await question()).findByRole('alert');
    await agree(user, 'Vazgeç');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await ask();
    await agree(user, 'Postayı gönder');
    await waitFor(() => expect(mailKeys).toHaveLength(3));
    const [first, retried, later] = mailKeys;
    expect(first).toBeTruthy();
    expect(retried).toBe(first);
    expect(later).toBeTruthy();
    expect(later).not.toBe(first);
  });
});

describe('a later version', () => {
  it('tells what becomes of the certificates, then shows it', async () => {
    jest.useFakeTimers();
    try {
      const { unmount } = showIssued();
      const settle = () => act(async () => jest.advanceTimersByTimeAsync(50));
      await settle();
      core.publish([row('n1', 1, []), row('n2', 1, [FIRST])]);
      unmount();
      render(<Page rights={{ bindTemplate: true, revoke: true }} />);
      await settle();
      expect(await card()).toHaveTextContent('Sürüm 2 ilan edildi; sertifikalar henüz sürüm 1');
      expect(await card()).toHaveTextContent('Birazdan kendiliğinden yeni sürüme geçer');
      core.follow();
      core.work();
      await act(async () => jest.advanceTimersByTimeAsync(10_000));
      expect(await card()).toHaveTextContent('Sürüm 2 sonucuna göre.');
      expect(await card()).toHaveTextContent('1 geçerli · 3 iptal');
      const [first] = within(await templates()).getAllByRole('listitem');
      expect(first).toHaveTextContent('posta: 1 sırada');
      // The mail is followed too
      core.post();
      await act(async () => jest.advanceTimersByTimeAsync(10_000));
      expect(first).toHaveTextContent('posta: 1 gönderildi');
    } finally {
      jest.useRealTimers();
    }
  });

  it('that somebody else published is read into the page around', async () => {
    const { user } = showIssued();
    await screen.findByText('Sayfa: sürüm 1');
    core.publish(RESULT);
    await press(user, 'Eksikleri gönder…');
    await waitFor(() => expect(screen.getByText('Sayfa: sürüm 2')).toBeInTheDocument());
  });
});

describe('the template of an award', () => {
  const TEMPLATES = { templates: [CLUB_AWARD, GOLD_ONE, PLAIN_ONE] };

  it('is chosen for one award, for all, and given back', async () => {
    const { user } = show(TEMPLATES);
    await press(user, 'Hepsi için seç: bütün ödüllerin şablonu');
    let drawer = await screen.findByRole('dialog', { name: 'Bütün ödüller: sertifika şablonu' });
    expect(await within(drawer).findByRole('radio', { name: /Katılım/ })).toBeDisabled();
    expect(drawer).toHaveTextContent('"Ödül adı" katmanı yok');
    // core leaves the club's out of what an Event may take; one Award may be given it back
    expect(within(drawer).queryByRole('radio', { name: /SKY LAB/ })).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('radio', { name: /Altın/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Uygula' }));
    await waitFor(async () =>
      expect(await templates()).toHaveTextContent(/(Altın çerçeve · yarışmanın şablonu.*){2}/),
    );

    await press(user, 'İkincilik: şablon seç');
    drawer = await screen.findByRole('dialog', { name: 'İkincilik: sertifika şablonu' });
    await user.click(await within(drawer).findByRole('radio', { name: /SKY LAB/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Uygula' }));
    const second = async () => within(await templates()).getAllByRole('listitem')[1];
    await waitFor(async () => expect(await second()).toHaveTextContent('ödülün şablonu'));

    await press(user, 'İkincilik: şablon seç');
    drawer = await screen.findByRole('dialog', { name: 'İkincilik: sertifika şablonu' });
    await user.click(await within(drawer).findByRole('button', { name: 'Varsayılana dön' }));
    await waitFor(async () => expect(await second()).toHaveTextContent('yarışmanın şablonu'));
  });

  it('keeps the drawer with the reason when core refuses it', async () => {
    const { user } = show(TEMPLATES);
    // Which layers it has is not told: core decides
    unread = /certificate-templates$/;
    await press(user, 'Birincilik: şablon seç');
    const drawer = await screen.findByRole('dialog', { name: 'Birincilik: sertifika şablonu' });
    await user.click(await within(drawer).findByRole('radio', { name: /Katılım/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Uygula' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('"Ödül adı" katmanı yok');
    expect(
      screen.getByRole('list', { name: 'Sertifika şablonları', hidden: true }),
    ).not.toHaveTextContent('Katılım');
  });

  it('is named by the award as it is now', async () => {
    const { user } = show();
    await user.click(await screen.findByRole('button', { name: 'Birincilik: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Düzenle…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Birincilik: düzenle' });
    const name = within(drawer).getByLabelText('Ödülün adı');
    await user.clear(name);
    await user.type(name, 'Büyük ödül');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(async () => expect(await templates()).toHaveTextContent('Büyük ödül'));
  });
});

describe('who sees what', () => {
  it('leaves a reader every state and no action', async () => {
    const { user } = showIssued(
      { competition: { ...COMPETITION, can: { publish: false } }, reader: { read: true } },
      { bindTemplate: false, revoke: false },
    );
    expect(await card()).toHaveTextContent('3 geçerli');
    expect(await templates()).toHaveTextContent('posta: 2 gönderildi');
    expect(
      screen.getByRole('button', { name: 'Birincilik: sertifikayı önizle' }),
    ).toBeInTheDocument();
    expect((await rowsOf(user))[2]).toHaveTextContent('Posta: gönderildi');
    expect(screen.queryByRole('button', { name: /gönder…$|şablon seç$|eylemler$/ })).toBeNull();
  });

  it('does not offer a new one for a standing certificate without the right to revoke', async () => {
    const { user } = showIssued(
      { reader: { read: true, issue: true } },
      { bindTemplate: false, revoke: false },
    );
    await rowsOf(user);
    await user.click(screen.getByRole('button', { name: 'Linus Torvalds, İkincilik: eylemler' }));
    expect((await screen.findAllByRole('menuitem')).map((one) => one.textContent)).toEqual([
      'Postayı yeniden gönder…',
    ]);
  });

  it('gives who edits the event but reads no certificate the templates alone', async () => {
    const { user } = show({ reader: { edit: true } }, { bindTemplate: true, revoke: false });
    await waitFor(async () => expect(await templates()).toHaveTextContent('Varsayılan şablon'));
    expect(await card()).not.toHaveTextContent('Henüz verilmedi');
    await press(user, 'Birincilik: şablon seç');
    const drawer = await screen.findByRole('dialog', { name: 'Birincilik: sertifika şablonu' });
    await user.click(await within(drawer).findByRole('radio', { name: /SKY LAB/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Uygula' }));
    await waitFor(async () => expect(await templates()).toHaveTextContent('ödülün şablonu'));
  });

  it.each([
    ['may not print an Award', () => PLAIN_ONE, 'Şablon seçilmedi'],
    ['is not told', () => ({ ...PLAIN_ONE, kinds: [] }), 'Şablon seçilmedi'],
    ['prints an Award', () => GOLD_ONE, 'Altın çerçeve · etkinliğin şablonu'],
  ])('says what the Awards take where the Event’s own template %s', async (_, own, line) => {
    show(
      { reader: { edit: true }, templates: [CLUB_AWARD, own()] },
      { bindTemplate: true, revoke: false },
      () =>
        core.answer('PUT', '/v1/certificate-template-bindings', {
          scope: 'event',
          scopeKey: 'e1',
          templateId: own().id,
        }),
    );
    await waitFor(async () => expect(await templates()).toHaveTextContent(line));
    expect(await templates()).not.toHaveTextContent('Varsayılan şablon');
  });

  it('passes over a chosen template whose latest version has lost the name of the Award', async () => {
    const ofAll = { ...GOLD_ONE };
    const ofFirst = { ...GOLD_ONE, id: 'gumus', name: 'Gümüş çerçeve' };
    const { user } = show(
      { reader: { edit: true }, templates: [CLUB_AWARD, ofAll, ofFirst] },
      { bindTemplate: true, revoke: false },
      () => {
        for (const [scope, scopeKey, templateId] of [
          ['competition', 'c1', ofAll.id],
          ['award', 'a1', ofFirst.id],
        ])
          core.answer('PUT', '/v1/certificate-template-bindings', { scope, scopeKey, templateId });
        // Published anew without it, after it was chosen
        ofFirst.kinds = PLAIN_ONE.kinds;
      },
    );
    await waitFor(async () =>
      expect(await templates()).toHaveTextContent(/(Altın çerçeve · yarışmanın şablonu.*){2}/),
    );
    expect(await templates()).not.toHaveTextContent('Gümüş çerçeve');

    ofAll.kinds = PLAIN_ONE.kinds;
    // Any choice reads them again
    await press(user, 'İkincilik: şablon seç');
    const drawer = await screen.findByRole('dialog', { name: 'İkincilik: sertifika şablonu' });
    await user.click(await within(drawer).findByRole('radio', { name: /SKY LAB/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Uygula' }));
    await waitFor(async () => expect(await templates()).toHaveTextContent('ödülün şablonu'));
    const [first] = within(await templates()).getAllByRole('listitem');
    expect(first).toHaveTextContent('Varsayılan şablon');
    expect(await templates()).not.toHaveTextContent('çerçeve');
  });

  it('shows the staff nothing of them, and asks nothing about templates', async () => {
    show({ reader: {} }, { bindTemplate: false, revoke: false });
    await screen.findByRole('list', { name: 'Ödüller' });
    await waitFor(() => expect(asked).toContain('GET /v1/competitions/c1/certificates'));
    expect(screen.queryByText('Derece sertifikaları')).not.toBeInTheDocument();
    expect(asked.filter((one) => one.includes('template'))).toEqual([]);
  });

  it('draws nothing over a core without them, whatever the reader may do', async () => {
    show();
    const { answer } = core;
    core.answer = (method, path, body) =>
      /certificate/.test(path) ? undefined : answer(method, path, body);
    await screen.findByRole('list', { name: 'Ödüller' });
    await waitFor(() => expect(asked).toContain('GET /v1/competitions/c1/certificates'));
    expect(screen.queryByText('Derece sertifikaları')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /şablon/ })).not.toBeInTheDocument();
  });

  it('offers nothing to write once the competition is cancelled, but a revocation', async () => {
    const { user } = show({}, undefined, () => {
      core.issue();
      core.work();
      core.post();
      core.cancel();
    });
    await rowsOf(user);
    expect(screen.queryByRole('button', { name: 'Eksikleri gönder…' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /şablon seç$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Linus Torvalds, İkincilik: eylemler' }));
    expect((await screen.findAllByRole('menuitem')).map((one) => one.textContent)).toEqual([
      'Postayı yeniden gönder…',
      'İptal et…',
    ]);
  });
});
