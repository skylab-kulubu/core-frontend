import { ProblemError } from '@/lib/api/core';
import type { NewsEmailSend, NewsVersion } from '@/lib/api/news';
import {
  audienceKey,
  audienceNamed,
  audienceText,
  canWithdrawEmail,
  countProblem,
  countText,
  emailBlockers,
  emailFormFrom,
  emailOn,
  emailPayload,
  emailWritable,
  emailSubject,
  emptyEmailForm,
  formatText,
  isEmailRefusal,
  hadItText,
  mailTaskHref,
  noAccountText,
  versionEmail,
  sendStatus,
  sendsOn,
  takenOffText,
  yearLabeler,
} from './news-email';

const version = (over: Partial<NewsVersion>) => ({ state: 'draft', ...over }) as NewsVersion;
const asks = { requested: true, audience: { all: true }, format: 'full' as const };
const send = (over: Partial<NewsEmailSend> = {}): NewsEmailSend => ({
  versionNumber: 2,
  state: 'sent',
  audience: { all: true },
  format: 'full',
  createdAt: '2026-12-10T10:00:00Z',
  ...over,
});
const delivery = (status: string, over = {}) => ({
  status,
  waiting: 0,
  sent: 0,
  failed: 0,
  undelivered: null,
  checkedAt: '2026-12-10T10:05:00Z',
  ...over,
});

describe('the switch', () => {
  it('is off without core’s field, and while it says so', () => {
    expect(emailOn(null)).toBe(false);
    expect(emailOn({})).toBe(false);
    expect(emailOn({ email: { enabled: false, summary: false } })).toBe(false);
    expect(emailOn({ email: { enabled: true, summary: false } })).toBe(true);
  });
});

describe('the request as the editor holds it', () => {
  it('starts as core starts a draft: the version’s own, YK’s once approved, none over a live one', () => {
    expect(emailFormFrom(version({ email: asks }), 'haber')).toMatchObject({
      requested: true,
      all: true,
      format: 'full',
      notPromotional: false,
    });
    expect(emailFormFrom(version({ state: 'live', email: asks }), 'haber').requested).toBe(false);
    expect(
      emailFormFrom(version({ state: 'approved', approval: 'approved', email: asks }), 'haber')
        .requested,
    ).toBe(false);
    expect(emailFormFrom(null, 'duyuru')).toEqual(emptyEmailForm('duyuru'));
    expect(emptyEmailForm('duyuru').format).toBe('full');
    expect(emptyEmailForm('haber').format).toBe('summary');
  });

  it('is a merge patch: every member clears the Teams, null takes the request off', () => {
    const form = { ...emptyEmailForm('haber'), requested: true, all: true, subject: ' Konu ' };
    expect(emailPayload(form)).toEqual({
      requested: true,
      audience: { all: true, teamIds: null },
      format: 'summary',
      subject: 'Konu',
      preheader: null,
      commercialContentAbsent: false,
    });
    expect(emailPayload({ ...form, requested: false })).toBeNull();
  });

  it('clears the year’s fields only for a core that knows them', () => {
    const form = { ...emptyEmailForm('haber'), requested: true };
    expect(emailPayload({ ...form, all: true }, true)?.audience).toEqual({
      all: true,
      teamIds: null,
      yearMembers: null,
      seasonId: null,
    });
    const audience = { all: false, yearMembers: true, seasonId: 's1' };
    const year = emailFormFrom(version({ email: { ...asks, audience } }), 'haber');
    expect(year.yearSeasonId).toBe('s1');
    expect(emailWritable(year, 'yk')).toBe(true);
    expect(emailPayload(year, true)?.audience).toEqual({
      all: false,
      teamIds: null,
      yearMembers: true,
      seasonId: 's1',
    });
  });

  it('waits for an audience, but a member names none', () => {
    const form = { ...emptyEmailForm('haber'), requested: true };
    expect(emailWritable(form, 'leader')).toBe(false);
    expect(emailWritable(form, 'yk')).toBe(false);
    expect(emailWritable(form, 'member')).toBe(true);
    expect(emailWritable({ ...form, teamIds: ['a'] }, 'leader')).toBe(true);
    expect(emailWritable({ ...form, requested: false }, 'leader')).toBe(true);
    expect(emailPayload(form)).toMatchObject({
      requested: true,
      audience: { all: false, teamIds: null },
    });
  });

  it('is not submitted without an audience, the statement, or with one a Leader may not choose', () => {
    const form = { ...emptyEmailForm('haber'), requested: true };
    expect(emailBlockers(form, 'leader')).toEqual([
      'E-postanın kime gideceğini seç.',
      'Tanıtım beyanını işaretle.',
    ]);
    expect(emailBlockers({ ...form, notPromotional: true }, 'member')).toEqual([]);
    const all = { ...form, all: true, notPromotional: true };
    expect(emailBlockers(all, 'yk')).toEqual([]);
    expect(emailBlockers(all, 'leader')).toHaveLength(1);
    expect(emailBlockers({ ...form, requested: false }, 'leader')).toEqual([]);
    const year = { ...form, yearSeasonId: 's1', notPromotional: true };
    expect(emailBlockers(year, 'yk', { seasonId: 's1', label: '2026–2027' })).toEqual([]);
    expect(emailBlockers(year, 'yk', { seasonId: 's2', label: '2027–2028' })).toEqual([
      'E-postanın kitlesindeki yıl artık seçilemez; kitleyi yeniden seç.',
    ]);
    expect(emailBlockers(year, 'yk', null)).toHaveLength(1);
    expect(emailBlockers(year, 'leader', null)).toEqual([
      'Yılın üyelerine yalnız YK gönderebilir; ekip seç.',
    ]);
  });

  it('tells a refusal of the request from any other', () => {
    const refusal = (status: number, code: string, fields = {}) =>
      new ProblemError(status, 'x', { code, fields });
    expect(isEmailRefusal(refusal(409, 'news_email_already_sent'))).toBe(true);
    expect(isEmailRefusal(refusal(422, 'news_team_invalid', { field: 'email' }))).toBe(true);
    expect(isEmailRefusal(refusal(422, 'news_team_invalid', { field: 'relatedTeamIds' }))).toBe(
      false,
    );
    expect(isEmailRefusal(refusal(503, 'news_email_unavailable'))).toBe(false);
    expect(isEmailRefusal(refusal(412, 'news_version_conflict'))).toBe(false);
  });
});

describe('the request a version stands with', () => {
  it('is the Leader’s, else the writer’s', () => {
    const leaderEmail = { ...asks, audience: { teamIds: ['a'] } };
    expect(versionEmail(version({ email: asks, leaderEmail }))).toBe(leaderEmail);
    expect(versionEmail(version({ email: asks }))).toBe(asks);
    expect(versionEmail(version({ email: { ...asks, requested: false } }))).toBeNull();
    expect(versionEmail(version({}))).toBeNull();
  });

  it('is YK’s once approved, and none when they took it off', () => {
    const asked = { email: asks, leaderEmail: asks, state: 'approved' as const };
    const approvedEmail = { ...asks, audience: { teamIds: ['a'] } };
    expect(versionEmail(version({ ...asked, approval: 'approved', approvedEmail }))).toBe(
      approvedEmail,
    );
    expect(versionEmail(version({ ...asked, approval: 'approved' }))).toBeNull();
  });

  it('names its audience, and counts a Team without a name instead of hiding it', () => {
    const name = (id: string) => ({ a: 'AIRLAB', b: 'WEBLAB' })[id];
    expect(audienceText({ all: true }, name)).toBe('Kayıtlı herkes');
    expect(audienceText({ teamIds: ['a', 'b'] }, name)).toBe('AIRLAB, WEBLAB');
    expect(audienceText({ teamIds: ['a', 'x'] }, name)).toBe('AIRLAB, 1 ekip daha');
    expect(audienceText({ teamIds: ['x'] }, name)).toBe('1 ekip');
    expect(audienceText(null, name)).toBe('Seçilmedi');
    const year = { yearMembers: true, seasonId: 's1' };
    const label = yearLabeler(
      [null, { seasonId: 's1', label: '2026–2027' }],
      [{ id: 's0', name: '2025-2026' }],
    );
    expect(audienceText(year, name, label)).toBe('2026–2027 yılı üyeleri');
    expect(audienceText({ ...year, seasonId: 's0' }, name, label)).toBe('2025-2026 yılı üyeleri');
    expect(audienceText(year, name)).toBe('Yılın üyeleri');
    expect(audienceNamed(year, name)).toBe(true);
    expect(audienceKey(year)).not.toBe(audienceKey({ ...year, seasonId: 's0' }));
    expect(audienceNamed({ teamIds: ['a', 'x'] }, name)).toBe(false);
    expect(audienceNamed({ all: true }, name)).toBe(true);
    expect(audienceKey({ teamIds: ['b', 'a', 'a'] })).toBe(audienceKey({ teamIds: ['a', 'b'] }));
  });

  it('shows the subject and the format that go', () => {
    expect(emailSubject(asks, 'Başlık', 'haber')).toBe('Başlık');
    expect(emailSubject(asks, 'Başlık', 'duyuru')).toBe('Duyuru: Başlık');
    expect(emailSubject({ ...asks, subject: 'Konu' }, 'Başlık', 'duyuru')).toBe('Konu');
    expect(formatText('summary', 'full')).toBe('Tam metin (özet şu an gönderilemiyor)');
    expect(formatText('summary', 'summary')).toBe('Özet ve bağlantı');
  });

  it('says how many it reaches, and why it cannot go', () => {
    const count = {
      audience: { all: true },
      counts: { members: 1200, followers: 0, total: 1200 },
      skipped: { optedOut: 30, noEmail: 4 },
      format: 'full' as const,
      sentFormat: 'full' as const,
      alreadySent: false,
    };
    expect(countText(count)).toBe('1.200 kişi (34 kişi e-posta almıyor)');
    expect(noAccountText(count)).toBeNull();
    // Members who opened no account yet are mailed as well
    const mixed = { ...count, counts: { ...count.counts, withoutAccount: 5, total: 1205 } };
    expect(countText(mixed)).toBe(
      '1.205 kişi: 1.200 hesabı olan, 5 hesabını açmamış üye (34 kişi e-posta almıyor)',
    );
    expect(countText({ ...mixed, skipped: { noAccount: 0 } })).toBe(
      '1.205 kişi: 1.200 hesabı olan, 5 hesabını açmamış üye',
    );
    expect(noAccountText({ ...mixed, skipped: { noAccount: 0 } })).toBeNull();
    const none = { ...count, counts: { ...count.counts, withoutAccount: 0 }, skipped: {} };
    expect(countText(none)).toBe('1.200 kişi');
    // An older core leaves them out and says so
    const year = { ...count, skipped: { ...count.skipped, noAccount: 5 } };
    expect(countText(year)).toBe('1.200 kişi (34 kişi e-posta almıyor)');
    expect(noAccountText(year)).toBe('5 üye hesabını açmadığı için almayacak.');
    expect(countProblem(count)).toBeNull();
    expect(countProblem({ ...count, alreadySent: true })).toMatch(/daha önce/);
    expect(countProblem({ ...count, counts: { members: 0, followers: 0, total: 0 } })).toMatch(
      /kimse yok/,
    );
  });
});

describe('who had the News by an earlier e-mail', () => {
  const said = 'Sayıda bu haberi daha önce alanlar da olabilir; onlara yeniden gitmez.';
  it.each([
    ['none was asked for', undefined, null],
    ['none has gone yet', [send({ state: 'waiting' }), send({ state: 'failed' })], null],
    ['one went', [send({ state: 'failed' }), send()], said],
    ['one is on its way', [send({ state: 'pending', sending: true })], said],
    ['one may have gone', [send({ state: 'cancelled', maybeSent: true })], said],
  ])('is said when %s', (_name, sends, line) => {
    expect(hadItText(sends)).toBe(line);
  });

  it('is not in what a send says it reached', () => {
    const counts = { members: 417, followers: 0, total: 417, queued: 0, failed: 0 };
    const lines = (over: object) =>
      sendStatus(send({ counts: { ...counts, alreadyReceived: 185, ...over } })).lines;
    expect(lines({ queued: 232 })).toEqual(['232 kişi', '185 kişi daha önce almıştı.']);
    expect(lines({})).toEqual(['232 kişi', '185 kişi daha önce almıştı.']);
  });
});

describe('where a send stands', () => {
  it.each([
    [send({ state: 'waiting', createdAt: undefined }), 'Bekliyor', 'Haber yayına girince gider.'],
    [send({ state: 'waiting' }), 'Bekliyor', 'Haber sitelere yazılınca gider.'],
    [send({ state: 'pending' }), 'Bekliyor', "SkyNotify'a veriliyor."],
    [
      send({ state: 'pending', code: 'http_503' }),
      'Bekliyor',
      "SkyNotify'a verilemedi; yeniden deneniyor.",
    ],
    [send({ state: 'failed', code: 'expired' }), 'Gönderilemedi', '24 saat içinde gönderilemedi.'],
    [
      send({ state: 'failed', code: 'news_send.year_not_set' }),
      'Gönderilemedi',
      'Üyelik yılı bitti, yenisi açılmadı; e-posta gitmedi. Yıl açılınca haberi yeni sürümle gönder.',
    ],
    [
      send({ state: 'cancelled', maybeSent: true }),
      'İptal edildi',
      "SkyNotify'dan yanıt gelmedi; e-posta gitmiş olabilir.",
    ],
    [
      send({ delivery: delivery('sending', { sent: 90, waiting: 10, failed: 2 }) }),
      'Gönderiliyor',
      '90 kişiye gönderildi · 10 sırada · 2 başarısız',
    ],
    [
      send({ delivery: delivery('sent', { sent: 100, undelivered: 3 }) }),
      'Gönderildi',
      '100 kişiye gönderildi · 3 ulaşmadı',
    ],
    [
      send({ delivery: delivery('cancelled', { sent: 5 }) }),
      "SkyNotify'da iptal edildi",
      '5 kişiye gönderildi',
    ],
    [send({ delivery: delivery('fire_failed') }), 'Gönderilemedi', '0 kişiye gönderildi'],
    [send({ delivery: delivery('scheduled') }), 'Zamanlandı', 'Saati gelince gidecek.'],
  ])('%#: %j', (row, label, line) => {
    const status = sendStatus(row);
    expect(status.label).toBe(label);
    expect(status.lines).toContain(line);
  });

  it.each([
    ['expired', '24 saat içinde gönderilemedi.'],
    ['team_gone', 'Kitledeki ekip artık yok.'],
    ['fire_failed', "Saati geldiğinde gönderilemedi; nedeni SkyNotify'da."],
    ['sender_not_allowed', 'Zamanlayan kişinin gönderme yetkisi kalmamıştı.'],
    ['audience_unavailable', 'Kitle artık yoktu.'],
    ['audience_empty', 'Kitlede e-posta alacak kimse yoktu.'],
    ['category_unknown', 'Kitledeki ekip artık yok.'],
    ['membership_year_over', 'Kitledeki yıl gönderimden önce bitti.'],
    ['record_archived', 'Haber o sırada yayında ya da herkese açık değildi.'],
    ['template_unavailable', "SkyNotify'da haber şablonu yok."],
    ['content_invalid', 'E-posta bu içerikle oluşturulamadı.'],
    ['content_gone', "E-postanın içeriği SkyNotify'da kalmamıştı."],
    ['account_erased', 'E-postadaki bir kişinin hesabı silindi.'],
    ['restored', 'SkyNotify yedekten döndü; bekleyen gönderim durduruldu.'],
    ['too_late', 'SkyNotify zamanında gönderemedi.'],
    ['not_enabled', "SkyNotify'da haber gönderimi kapalıydı."],
    ['keycloak_unavailable', 'Geçici bir arıza yüzünden gönderilemedi; yeni sürümle yeniden iste.'],
    [
      'preference_unavailable',
      'Geçici bir arıza yüzünden gönderilemedi; yeni sürümle yeniden iste.',
    ],
    ['record_unavailable', 'Geçici bir arıza yüzünden gönderilemedi; yeni sürümle yeniden iste.'],
    ['internal_error', 'Geçici bir arıza yüzünden gönderilemedi; yeni sürümle yeniden iste.'],
    ['news_send.private_record', 'Haber herkese açık değil.'],
    ['news_send.team_unknown', 'Kitledeki ekip artık yok.'],
    ['news_send.year_changed', 'Kitledeki yıl gönderimden önce bitti.'],
    ['news_send.no_recipients', 'Kitlede e-posta alacak kimse yoktu.'],
    ['news_send.not_published', 'Haber gönderim sırasında yayında değildi.'],
    ['news_send.template_missing', "SkyNotify'da haber şablonu yok."],
    ['schedule.content_invalid', 'E-posta bu içerikle oluşturulamadı.'],
    ['schedule.variables_missing', 'E-posta bu içerikle oluşturulamadı.'],
    ['schedule.not_scheduled', 'Zamanlanmış gönderim o sırada değişti; yeni sürümle yeniden iste.'],
  ])('says why it failed: %s', (code, line) => {
    expect(sendStatus(send({ state: 'failed', code })).lines).toEqual([line]);
  });

  it.each([
    undefined,
    'refused',
    'validation.error',
    'request.malformed',
    'request.too_large',
    'request.headers_too_large',
    'attachment.not_allowed',
    'send.inbox_not_supported',
    'schedule.not_supported',
    'news_send.teams_invalid',
    'news_send.year_invalid',
    'news_send.slug_too_long',
    'news_send.commercial_statement_required',
    'news_send.idempotency_key_required',
    'news_send.idempotency_key_reused',
    'news_send.already_sent',
    'news_send.new_one',
  ])('calls the request at fault, with the code to report: %s', (code) => {
    expect(sendStatus(send({ state: 'failed', code })).lines).toEqual([
      `Gönderim isteği hatalı; yöneticiye bildir.${code ? ` Kod: ${code}` : ''}`,
    ]);
  });

  it.each([undefined, delivery('sending', { sent: 90 }), delivery('scheduled')])(
    'neither failed nor on its way once core cannot learn how it ended (%#)',
    (last) => {
      const unknown = send({ code: 'result_unknown', delivery: last });
      expect(sendStatus(unknown)).toEqual({
        label: 'Sonucu bilinmiyor',
        chip: 'pending',
        lines: ["Sonucu öğrenilemedi; SkyNotify'daki gönderimlere bak."],
      });
      expect(takenOffText([unknown])).toBe('');
      expect(sendsOn({ publication: 'unpublished', emailSends: [unknown] })).toBe(false);
    },
  );

  it('is still on its way while others wait behind the addresses that failed', () => {
    const going = send({ delivery: delivery('failed', { sent: 80, waiting: 15, failed: 5 }) });
    expect(sendStatus(going)).toEqual({
      label: 'Gönderiliyor',
      chip: 'upcoming',
      lines: ['80 kişiye gönderildi · 15 sırada · 5 başarısız'],
    });
    expect(takenOffText([going])).toBe("SkyNotify'a verilen e-posta durmaz.");
    expect(sendsOn({ publication: 'unpublished', emailSends: [going] })).toBe(true);
    expect(sendStatus({ ...going, code: 'result_unknown' }).label).toBe('Sonucu bilinmiyor');
  });

  it.each([0, undefined])(
    'went, though some addresses failed, once nobody waits (%s)',
    (waiting) => {
      const went = send({ delivery: delivery('failed', { sent: 95, waiting, failed: 5 }) });
      expect(sendStatus(went)).toEqual({
        label: 'Gönderildi',
        chip: 'live',
        lines: ['95 kişiye gönderildi · 5 başarısız'],
      });
      expect(takenOffText([went])).toBe('');
      expect(sendsOn({ publication: 'unpublished', emailSends: [went] })).toBe(false);
    },
  );

  it('failed when it reached nobody', () => {
    const failed = send({ delivery: delivery('failed', { sent: 0, failed: 5 }) });
    expect(sendStatus(failed)).toEqual({
      label: 'Gönderilemedi',
      chip: 'cancelled',
      lines: ['0 kişiye gönderildi · 5 başarısız'],
    });
    expect(sendsOn({ publication: 'unpublished', emailSends: [failed] })).toBe(false);
  });

  it.each(['sending', 'sent', 'failed'])(
    'says it is paused, whatever its status is (%s)',
    (status) => {
      const paused = send({
        delivery: delivery(status, { sent: 90, waiting: 10, stopped: 'paused', remaining: 10 }),
      });
      expect(sendStatus(paused)).toEqual({
        label: 'Duraklatıldı',
        chip: 'upcoming',
        lines: ['90 kişiye gönderildi · 10 sırada', "SkyNotify'dan sürdürülür."],
      });
      expect(takenOffText([paused])).toBe("Duraklatılan e-posta SkyNotify'dan sürdürülürse gider.");
      expect(sendsOn({ publication: 'unpublished', emailSends: [paused] })).toBe(false);
      // core stopped asking: what it does not know comes first
      expect(sendStatus({ ...paused, code: 'result_unknown' }).label).toBe('Sonucu bilinmiyor');
    },
  );

  it.each([
    [12, "12 kişiye gitmedi. Kalanlara SkyNotify'dan gönderilir."],
    [0, 'İptal edildiğinde sırada kimse kalmamıştı.'],
    [undefined, "Kalanlara SkyNotify'dan gönderilir."],
  ])('says who a cancellation partway left out (%s)', (remaining, line) => {
    for (const status of ['sending', 'sent', 'failed']) {
      const cancelled = send({
        delivery: delivery(status, { sent: 88, stopped: 'cancelled_partway', remaining }),
      });
      expect(sendStatus(cancelled)).toEqual({
        label: 'İptal edildi',
        chip: 'cancelled',
        lines: ['88 kişiye gönderildi', line],
      });
      expect(takenOffText([cancelled])).toBe('');
    }
  });

  it('says that one cancelled before its time reached nobody', () => {
    const cancelled = send({
      state: 'cancelled',
      delivery: delivery('cancelled', { stopped: 'cancelled_before_time' }),
    });
    expect(sendStatus(cancelled)).toEqual({
      label: 'İptal edildi',
      chip: 'cancelled',
      lines: ["Saatinden önce SkyNotify'da iptal edildi; kimseye gitmedi."],
    });
  });

  it('a cancelled one that surely did not go says nothing more', () => {
    expect(sendStatus(send({ state: 'cancelled' })).lines).toEqual([]);
  });

  it('is taken back only while it waits on a live News, by who may narrow it', () => {
    const view = (sends: NewsEmailSend[], over = {}) => ({
      can: { restrict: true },
      publication: 'live' as const,
      live: version({ state: 'live' }),
      emailSends: sends,
      ...over,
    });
    expect(canWithdrawEmail(view([send({ state: 'pending' })]))).toBe(true);
    expect(canWithdrawEmail(view([send({ state: 'waiting' })]))).toBe(true);
    // Approved for later: it goes with its version
    expect(canWithdrawEmail(view([send({ state: 'waiting', createdAt: undefined })]))).toBe(false);
    expect(canWithdrawEmail(view([send()]))).toBe(false);
    expect(canWithdrawEmail(view([send({ state: 'pending' })], { can: {} }))).toBe(false);
    expect(canWithdrawEmail(view([send({ state: 'pending' })], { publication: 'expired' }))).toBe(
      false,
    );
    expect(canWithdrawEmail(null)).toBe(false);
    // Newer core says so itself: not while one is on its way
    const can = (withdrawEmail: boolean) => ({ can: { restrict: true, withdrawEmail } });
    expect(canWithdrawEmail(view([send({ state: 'pending' })], can(true)))).toBe(true);
    expect(canWithdrawEmail(view([send({ state: 'pending', sending: true })], can(false)))).toBe(
      false,
    );
  });

  it('says what taking the News off does to its mails', () => {
    expect(takenOffText(undefined)).toBe('');
    expect(takenOffText([send({ delivery: delivery('sent') })])).toBe('');
    expect(takenOffText([send()])).toBe("SkyNotify'a verilen e-posta durmaz.");
    expect(takenOffText([send({ state: 'waiting' })])).toBe('Bekleyen e-posta iptal edilir.');
    expect(takenOffText([send({ state: 'pending' })])).toBe(
      "Bekleyen e-posta iptal edilir. SkyNotify'a verilen e-posta durmaz.",
    );
    expect(takenOffText([send({ state: 'pending', sending: true })])).toBe(
      "SkyNotify'a verilen e-posta durmaz.",
    );
    expect(sendsOn({ publication: 'unpublished', emailSends: [send()] })).toBe(true);
    expect(sendsOn({ publication: 'live', emailSends: [send()] })).toBe(false);
  });

  it('has its page in SkyNotify', () => {
    expect(mailTaskHref('t1', 'https://notify.example/')).toBe(
      'https://notify.example/mail-tasks/show/t1',
    );
  });
});
