import { ProblemError } from '@/lib/api/core';
import {
  coreProblemMessage,
  eventRestoreProblemMessage,
  formInUseOf,
  groupWriteProblemMessage,
  isFormInUse,
  isPerFileRefusal,
} from '@/lib/core-problems';

function problem(status: number, code: string, fields: Record<string, unknown> = {}) {
  return new ProblemError(status, 'Core title', { code, detail: 'Core detail.', fields });
}

describe('coreProblemMessage', () => {
  it('names the purpose limit when the file is too large', () => {
    expect(
      coreProblemMessage(
        problem(413, 'media_too_large', { purpose: 'event_gallery', maxBytes: 10485760 }),
      ),
    ).toBe('Dosya çok büyük: Etkinlik galerisi için en fazla 10 MB yüklenebilir.');
  });

  it('lists the types the purpose accepts when the content is another type', () => {
    expect(
      coreProblemMessage(
        problem(415, 'media_type_not_allowed', {
          purpose: 'event_cover',
          allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
        }),
      ),
    ).toBe(
      'Bu dosya türü Etkinlik kapağı için kabul edilmiyor. Kabul edilenler: JPEG, PNG, WebP, GIF.',
    );
  });

  it.each([
    [
      400,
      'purpose_unknown',
      'club_poster',
      'Sunucu bu yükleme amacını tanımıyor (club_poster). Sayfayı yenileyip tekrar dene; sürerse yöneticiye haber ver.',
    ],
    [403, 'purpose_forbidden', 'event_cover', 'Etkinlik kapağı yüklemeye yetkin yok.'],
    [
      422,
      'private_media_disabled',
      'certificate_asset',
      'Sertifika şablon görseli gizli bir dosya türü ve gizli dosya depolama henüz açılmadı; şimdilik yüklenemez.',
    ],
    [
      400,
      'purpose_requires_direct_upload',
      'video',
      'Video büyük dosya yüklemesiyle gönderilir; buradan yüklenemez.',
    ],
  ])('explains %i %s', (status, code, purpose, message) => {
    expect(coreProblemMessage(problem(status, code, { purpose }))).toBe(message);
  });

  describe('linking a Media on save', () => {
    it('says a Media uploaded for another purpose cannot take this role', () => {
      expect(
        coreProblemMessage(
          problem(422, 'media_purpose_mismatch', {
            mediaId: 'm1',
            role: 'event_cover',
            purpose: 'event_gallery',
          }),
        ),
      ).toBe(
        'Bu dosya Etkinlik galerisi için yüklenmiş; etkinlik kapağı olarak kullanılamaz. Dosyayı bu alan için yeniden yükle.',
      );
    });

    it('says a Media that is gone must be uploaded again', () => {
      expect(
        coreProblemMessage(
          problem(422, 'media_not_linkable', { mediaId: 'm1', role: 'event_gallery' }),
        ),
      ).toBe(
        'Seçilen dosya artık kullanılamıyor: silinmiş, arşivlenmiş ya da kaydedilmeden süresi dolmuş. Dosyayı yeniden yükle.',
      );
    });

    it('refuses another Owner team photo', () => {
      expect(
        coreProblemMessage(
          problem(403, 'media_team_mismatch', { mediaId: 'm1', role: 'event_cover' }),
        ),
      ).toBe(
        'Bu fotoğraf başka bir ekibin etkinliğinde kullanılıyor. Yalnız kendi ekibinin fotoğraflarını kullanabilirsin.',
      );
    });
  });

  describe('upload limit', () => {
    const budget = { maxUploads: 100, uploadWindowSeconds: 600, maxDailyBytes: 2147483648 };

    it('says which limit was hit and how long to wait', () => {
      expect(
        coreProblemMessage(
          problem(429, 'media_rate_limited', {
            ...budget,
            limit: 'uploads',
            retryAfterSeconds: 240,
          }),
        ),
      ).toBe(
        'Yükleme sınırına ulaştın: 10 dakikada en fazla 100 dosya. 4 dakika sonra tekrar dene.',
      );
      expect(
        coreProblemMessage(
          problem(429, 'media_rate_limited', {
            ...budget,
            limit: 'volume',
            retryAfterSeconds: 5400,
          }),
        ),
      ).toBe('Yükleme sınırına ulaştın: günde en fazla 2 GB. 1 saat 30 dakika sonra tekrar dene.');
    });

    it.each([
      [45, '45 saniye'],
      [61, '2 dakika'],
      [3600, '1 saat'],
    ])('rounds a %i second wait up to %s', (seconds, wait) => {
      expect(
        coreProblemMessage(
          problem(429, 'media_rate_limited', {
            ...budget,
            limit: 'uploads',
            retryAfterSeconds: seconds,
          }),
        ),
      ).toContain(`${wait} sonra tekrar dene.`);
    });
  });
});

describe('coreProblemMessage without a known code', () => {
  it("never shows core's English detail for a code it does not know", () => {
    expect(
      coreProblemMessage(
        new ProblemError(400, 'Bad Request', {
          code: 'media_new_rule',
          detail: 'A new rule refused it.',
        }),
      ),
    ).toBe('İstek geçersiz. Girdiklerini denetleyip tekrar dene.');
  });

  it('says the status in Turkish, then the caller text for anything that is not a problem', () => {
    expect(coreProblemMessage(new ProblemError(500, 'Internal Server Error'))).toBe(
      'Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.',
    );
    expect(coreProblemMessage(new Error('boom'), 'Galeri yüklenemedi')).toBe('Galeri yüklenemedi');
  });
});

describe('isPerFileRefusal', () => {
  it('is true for a refusal about the file itself, with or without a code', () => {
    expect(isPerFileRefusal(problem(413, 'media_too_large', { maxBytes: 10485760 }))).toBe(true);
    expect(isPerFileRefusal(problem(415, 'media_type_not_allowed'))).toBe(true);
    expect(isPerFileRefusal(new ProblemError(413, 'Request Entity Too Large'))).toBe(true);
  });

  it('is false for refusals the next file would meet too', () => {
    expect(isPerFileRefusal(problem(429, 'media_rate_limited', { retryAfterSeconds: 60 }))).toBe(
      false,
    );
    expect(isPerFileRefusal(problem(403, 'purpose_forbidden'))).toBe(false);
    expect(isPerFileRefusal(new ProblemError(502, 'Bad Gateway'))).toBe(false);
    expect(isPerFileRefusal(new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('coreProblemMessage for a bare 413', () => {
  it("names core's single-step limit", () => {
    expect(coreProblemMessage(new ProblemError(413, 'Request Entity Too Large'))).toBe(
      'Dosya çok büyük: sunucu tek seferde en fazla 20 MB kabul ediyor.',
    );
  });

  it('says the same once core codes it', () => {
    expect(coreProblemMessage(problem(413, 'body_too_large', { max: 51 * 1024 * 1024 }))).toBe(
      'Dosya çok büyük: sunucu tek seferde en fazla 20 MB kabul ediyor.',
    );
  });
});

describe('coreProblemMessage for a coded 413', () => {
  it('says the image has too many pixels, with the limit core sent', () => {
    expect(
      coreProblemMessage(
        problem(413, 'media_image_too_large', { purpose: 'event_cover', maxPixels: 50_000_000 }),
      ),
    ).toBe(
      'Görselin çözünürlüğü çok yüksek (en çok 50 milyon piksel). Daha küçük boyutta kaydedip yeniden yükle.',
    );
    expect(
      coreProblemMessage(
        problem(413, 'media_image_too_large', { purpose: 'event_cover', maxPixels: 12_500_000 }),
      ),
    ).toBe(
      'Görselin çözünürlüğü çok yüksek (en çok 12,5 milyon piksel). Daha küçük boyutta kaydedip yeniden yükle.',
    );
  });

  it('says the image has too many pixels without a limit when core sent none', () => {
    expect(
      coreProblemMessage(problem(413, 'media_image_too_large', { purpose: 'event_cover' })),
    ).toBe('Görselin çözünürlüğü çok yüksek. Daha küçük boyutta kaydedip yeniden yükle.');
  });

  it("names the purpose's own maximum, not the single-step limit", () => {
    expect(
      coreProblemMessage(
        problem(413, 'media_too_large', { purpose: 'event_cover', maxBytes: 10 * 1024 * 1024 }),
      ),
    ).toBe('Dosya çok büyük: Etkinlik kapağı için en fazla 10 MB yüklenebilir.');
    expect(coreProblemMessage(problem(413, 'media_too_large', { purpose: 'event_cover' }))).toBe(
      'Dosya Etkinlik kapağı için çok büyük.',
    );
  });

  it("uses the code's own message for other 413 codes", () => {
    expect(
      coreProblemMessage(problem(413, 'import_too_large', { maxBytes: 2 * 1024 * 1024 })),
    ).toBe("Liste 2 MB'tan büyük.");
    expect(coreProblemMessage(problem(413, 'import_too_many_rows', { maxRows: 1000 }))).toBe(
      'Liste 1000 satırdan uzun; böl ve ayrı ayrı içe aktar.',
    );
  });

  it('never names the single-step limit for a 413 code it does not know', () => {
    expect(coreProblemMessage(problem(413, 'media_new_limit'))).toBe('Dosya çok büyük.');
  });
});

describe('coreProblemMessage for any core refusal', () => {
  it.each([
    [400, 'Bad Request', 'İstek geçersiz. Girdiklerini denetleyip tekrar dene.'],
    [401, 'Unauthorized', 'Oturumun sona ermiş. Sayfayı yenileyip yeniden giriş yap.'],
    [403, 'Forbidden', 'Bu işlem için yetkin yok.'],
    [404, 'Not Found', 'Kayıt bulunamadı; silinmiş olabilir.'],
    [
      409,
      'Conflict',
      'Kayıt şu anki durumunda buna uygun değil ya da aynı bilgilerle başka bir kayıt var.',
    ],
    [410, 'Gone', 'Kayıt artık yok.'],
    [422, 'Unprocessable Entity', 'Gönderilen bilgiler geçersiz. Alanları denetleyip tekrar dene.'],
    [429, 'Too Many Requests', 'Çok fazla istek gönderildi. Biraz bekleyip tekrar dene.'],
    [502, 'Bad Gateway', 'Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.'],
    [503, 'HTTP 503', 'Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.'],
  ])('says %i (%s) in Turkish', (status, title, message) => {
    expect(coreProblemMessage(new ProblemError(status, title), 'Kaydedilemedi')).toBe(message);
  });

  it("keeps the caller's text for a status it has no sentence for", () => {
    expect(coreProblemMessage(new ProblemError(418, "I'm a teapot"), 'Kaydedilemedi')).toBe(
      'Kaydedilemedi',
    );
  });

  it('says the server could not be reached when fetch itself failed', () => {
    for (const message of [
      'Failed to fetch',
      'NetworkError when attempting to fetch resource.',
      'Load failed',
    ]) {
      expect(coreProblemMessage(new TypeError(message), 'Kaydedilemedi')).toBe(
        'Sunucuya ulaşılamadı. Bağlantını denetleyip tekrar dene.',
      );
    }
  });

  it.each([
    [400, 'Bad Request', 'İstek geçersiz. Girdiklerini denetleyip tekrar dene.'],
    [403, 'Forbidden', 'Bu işlem için yetkin yok.'],
    [404, 'Not Found', 'Kayıt bulunamadı; silinmiş olabilir.'],
    [
      409,
      'Conflict',
      'Kayıt şu anki durumunda buna uygun değil ya da aynı bilgilerle başka bir kayıt var.',
    ],
    [422, 'Unprocessable Entity', 'Gönderilen bilgiler geçersiz. Alanları denetleyip tekrar dene.'],
  ])(
    "never shows core's English title or detail on a %i: the status says it in Turkish",
    (status, title, message) => {
      const said = coreProblemMessage(
        new ProblemError(status, title, {
          detail: 'session ss-1 is referenced by 3 check-ins and cannot be deleted',
        }),
        'Kaydedilemedi',
      );
      expect(said).toBe(message);
      expect(said).not.toContain(title);
      expect(said).not.toContain('referenced');
    },
  );

  it('says the caller’s general Turkish text for a status it has no sentence for', () => {
    expect(
      coreProblemMessage(
        new ProblemError(418, "I'm a teapot", { detail: 'An English sentence.' }),
        'Kaydedilemedi',
      ),
    ).toBe('Kaydedilemedi');
  });

  it('uses a Turkish sentence for the codes the panel meets, over the detail', () => {
    expect(
      coreProblemMessage(
        new ProblemError(403, 'Session Not Open', { code: 'session_closed', detail: 'closed' }),
        'x',
      ),
    ).toBe('Bu oturum şu an girişe açık değil.');
    expect(
      coreProblemMessage(new ProblemError(403, 'Forbidden', { code: 'event_managed' }), 'x'),
    ).toBe('Bu kısa link bir etkinliğe ait; etkinliğin sayfasından değiştir.');
    expect(coreProblemMessage(new ProblemError(409, 'Conflict', { code: 'managed' }), 'x')).toBe(
      'Bu kısa link sistem tarafından yönetiliyor; buradan değiştirilemez.',
    );
    expect(coreProblemMessage(problem(422, 'club_domain'), 'x')).toBe(
      'Kulüp adresi kişisel ya da birincil e-posta olamaz; okul ya da kişisel adresi birincil yap.',
    );
  });

  it('says the mail list titles of a core without their codes in Turkish', () => {
    expect(coreProblemMessage(new ProblemError(422, 'No mail recipients'), 'x')).toBe(
      'E-posta gönderilecek alıcı yok.',
    );
    expect(coreProblemMessage(new ProblemError(503, 'SkyNotify is not configured'), 'x')).toBe(
      'E-posta gönderimi şu an kullanılamıyor; yöneticiye haber ver.',
    );
  });

  it('lets the caller word a status for its own action', () => {
    expect(
      coreProblemMessage(new ProblemError(403, 'Forbidden'), 'x', {
        403: 'Bunu geri almaya yetkin yok.',
      }),
    ).toBe('Bunu geri almaya yetkin yok.');
    expect(
      coreProblemMessage(new ProblemError(500, 'Internal Server Error'), 'x', {
        403: 'Bunu geri almaya yetkin yok.',
      }),
    ).toBe('Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.');
  });

  it("never shows core's detail on a server error: it can name internal paths and roles", () => {
    expect(
      coreProblemMessage(
        new ProblemError(502, 'Bad Gateway', { detail: 'mail: POST /v1/lists/x status 500' }),
        'x',
      ),
    ).toBe('Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.');
    expect(
      coreProblemMessage(
        new ProblemError(503, 'Service Unavailable', {
          detail: 'mail: lists forbidden — grant skynotify:lists:write on core SA',
        }),
        'x',
      ),
    ).toBe('Sunucu isteği tamamlayamadı. Biraz sonra tekrar dene.');
  });

  it("treats core's RFC 9110 status names as saying nothing more", () => {
    expect(
      coreProblemMessage(
        new ProblemError(422, 'Bad Request', { detail: 'Unprocessable Content' }),
        'x',
      ),
    ).toBe('Gönderilen bilgiler geçersiz. Alanları denetleyip tekrar dene.');
    expect(
      coreProblemMessage(
        new ProblemError(400, 'Bad Request', { detail: 'Content Too Large' }),
        'x',
      ),
    ).toBe('İstek geçersiz. Girdiklerini denetleyip tekrar dene.');
  });

  it.each([
    ['ytu_managed_field', 409, 'Bu alan YTÜ hesabından geliyor; buradan değiştirilemez.'],
    ['event_not_published', 409, 'Etkinlik henüz yayımlanmadı.'],
    ['event_cancelled', 409, 'Etkinlik iptal edilmiş.'],
    ['event_has_tickets', 409, 'Etkinliğin kaydı var; taslağa alınamaz.'],
    ['event_has_competitors', 409, 'Etkinliğin yarışmacısı var; taslağa alınamaz.'],
    ['event_ended', 409, 'Etkinlik bitmiş; iptal edilemez.'],
    ['event_not_draft', 409, 'Yalnız taslak etkinlik silinir.'],
    ['event_archived', 409, 'Etkinlik arşivlenmiş.'],
    ['event_not_cancelled', 409, 'Etkinlik iptal edilmemiş.'],
    ['registration_closed', 409, 'Etkinliğin kayıtları kapalı.'],
    ['event_location_invalid', 400, 'Konum geçersiz: noktayı ve açık adresi denetle.'],
    ['background_pdf_pages', 400, 'PDF arka plan tek sayfa olmalı.'],
    ['layout_not_verifiable', 400, "Doğrulama QR'ı ya da sertifika kodundan biri gerekli."],
    ['layout_element_out_of_bounds', 400, 'Bir katman sayfanın dışına taşıyor.'],
    ['render_failed', 400, 'PDF oluşturulamadı; sürerse yöneticiye haber ver.'],
    ['renderer_unavailable', 503, 'PDF oluşturucu kapalı; biraz sonra tekrar dene.'],
    [
      'asset_type_unsupported',
      400,
      'Dosya türü desteklenmiyor: görseller PNG, JPEG, WebP ya da SVG olmalı; arka plan PDF de olabilir.',
    ],
    [
      'event_attendee_note_invalid',
      400,
      'Katılımcı notu geçersiz: en çok 1000 karakter, görünmez karakter olmasın.',
    ],
    [
      'event_ticket_note_invalid',
      400,
      'Bilet duyurusu en çok 500 karakter olabilir, görünmez karakter içermemeli.',
    ],
    [
      'invalid_name',
      422,
      'Grup adı 2-24 karakter olmalı: büyük harfle başlar, yalnız büyük harf (A-Z), rakam ve tire içerir (ör. WEBLAB, AI-LAB).',
    ],
    ['reserved_name', 422, 'Bu grup adı ayrılmış; başka bir ad seç.'],
    ['name_taken', 409, 'Bu ad başka bir grupta ya da kayıtta kullanılıyor; başka bir ad seç.'],
    ['privileged_root', 409, 'Bu grubun adı değiştirilemez: üyelerinin yönetim yetkisi değişirdi.'],
    ['ticket_status_unavailable', 503, 'Bilet durumuna şu an ulaşılamıyor; yöneticiye haber ver.'],
    ['ticket_query_required', 400, 'Aramak için e-posta ya da kişi gerekli.'],
    ['request_key_too_long', 400, 'İstek geçersiz; sayfayı yenileyip tekrar dene.'],
    ['user_id_invalid', 400, 'Kişi geçersiz; listeden yeniden seç.'],
    ['already_checked_in', 409, 'Bu kişi bu oturuma zaten girmiş.'],
    ['ambiguous_match', 409, 'Birden fazla bilet eşleşti; bilet koduyla dene.'],
    ['door_query_required', 400, 'Ad, e-posta ya da bilet kodu yaz.'],
    ['door_target_invalid', 400, 'Kişi geçersiz; listeden yeniden seç.'],
    ['session_not_in_event', 400, 'Bu bilet oturumun etkinliğine ait değil.'],
    ['skypass_qr_expired', 401, 'SkyPass kodunun süresi dolmuş; karttaki yeni kodu okut.'],
    [
      'skypass_wallet_code_used',
      409,
      'Bu SkyPass kodu kullanılmış; bir dakika içinde çıkan yeni kodu okut.',
    ],
    [
      'skypass_apple_pass_revoked',
      410,
      'Bu kart iptal edilmiş; kişiden SkyApp’teki QR’ı açmasını iste.',
    ],
    [
      'media_name_invalid',
      400,
      'Dosya adında geçersiz karakter var; dosyayı yeniden adlandırıp yükle.',
    ],
    ['media_busy', 503, 'Sunucu şu an başka görselleri işliyor; biraz sonra tekrar yükle.'],
    [
      'private_media_unavailable',
      503,
      'Dosya deposuna şu an ulaşılamıyor; biraz sonra tekrar dene.',
    ],
    [
      'ticket_image_invalid',
      400,
      'Bilet görseli geçersiz: görseli yeniden seç, seçili alan görselin içinde kalsın.',
    ],
    ['raffle_directory_unavailable', 503, 'Kişi listesi okunamadı; biraz sonra tekrar dene.'],
    ['event_status_invalid', 400, 'Yeni etkinlik yalnız taslak ya da yayında oluşturulur.'],
    ['feedback_mode_invalid', 400, 'Geri bildirim seçimi geçersiz; listeden yeniden seç.'],
    ['entry_mode_invalid', 400, 'Kapı düzeni geçersiz; listeden yeniden seç.'],
    ['copy_fields_required', 400, 'Ad ve başlangıç gerekli.'],
    [
      'event_list_filter_invalid',
      400,
      'Etkinlik filtresi geçersiz; filtreleri temizleyip tekrar dene.',
    ],
    ['no_mail_recipients', 422, 'E-posta gönderilecek alıcı yok.'],
    ['mail_unavailable', 503, 'E-posta gönderimi şu an kullanılamıyor; yöneticiye haber ver.'],
    [
      'mail_upstream_refused',
      502,
      'E-posta listesi oluşturulamadı. Biraz sonra tekrar dene; sürerse yöneticiye haber ver.',
    ],
    ['ticket_id_required', 400, 'Sertifika verilecek kişiyi seç.'],
    ['ticket_invalid', 400, 'Bu bilete sertifika verilemez; sayfayı yenileyip kişiyi yeniden seç.'],
    [
      'attendance_rule_required',
      400,
      'Önce sertifika kuralını seç; kural "Yok" iken sertifika üretilmez.',
    ],
    [
      'resend_scope_invalid',
      400,
      'Kimlere yeniden gönderileceği seçilmedi; sayfayı yenileyip tekrar dene.',
    ],
    [
      'certificate_mail_unavailable',
      503,
      'Sertifika postası şu an gönderilemiyor; yöneticiye haber ver.',
    ],
    [
      'certificate_queue_unavailable',
      503,
      'Sertifika üretimi şu an kullanılamıyor; yöneticiye haber ver.',
    ],
    [
      'certificate_templates_unavailable',
      503,
      'Sertifika şablonları şu an kullanılamıyor; yöneticiye haber ver.',
    ],
    [
      'certificate_fonts_unavailable',
      503,
      'Sertifika yazı tipleri şu an kullanılamıyor; yöneticiye haber ver.',
    ],
    ['template_from_invalid', 400, 'Başlangıç şablonu geçersiz; listeden yeniden seç.'],
    ['template_id_required', 400, 'Şablon seç.'],
    ['template_binding_invalid', 400, 'Bu şablon burada kullanılamaz; başka bir şablon seç.'],
    ['binding_scope_invalid', 400, 'Şablon buraya atanamaz; sayfayı yenileyip yeniden dene.'],
    [
      'binding_scope_key_invalid',
      400,
      'Şablonun atanacağı yer geçersiz; sayfayı yenileyip yeniden seç.',
    ],
    [
      'template_award_title_missing',
      400,
      'Bu şablonda "Ödül adı" katmanı yok. Şablona ekleyip yayınla ya da başka bir şablon seç.',
    ],
    [
      'award_not_granted',
      409,
      'Son ilan edilen sürüm bu ödülü bu kişiye vermiyor; sertifika verilmez.',
    ],
    ['certificate_replaced', 409, 'Sertifikanın yenisi zaten verilmiş; sayfayı yenile.'],
    ['competition_status', 409, 'Yarışmanın durumu buna izin vermiyor; sayfayı yenile.'],
    ['competition_conflict', 409, 'Yarışma bu arada değişti; sayfayı yenileyip tekrar dene.'],
    ['score_changed', 409, 'Bu arada başka biri puanı değiştirdi; sayfayı yenile.'],
    ['result_changed', 409, 'Sonuç bu arada değişti; önizlemeyi yenileyip yeniden dene.'],
    ['nothing_to_publish', 409, 'İlan edilecek değişiklik yok.'],
    ['ticket_taken', 409, 'Seçilenlerden biri zaten katılımcı; sayfayı yenileyip yeniden seç.'],
    ['entrant_mode', 409, 'Yarışmanın katılım biçimi buna izin vermiyor; sayfayı yenile.'],
    ['entrants_exist', 409, 'Yarışmaya katılımcı eklenmiş; katılım biçimi artık değişmez.'],
    ['team_name_taken', 409, 'Bu yarışmada aynı adda bir takım var; başka bir ad yaz.'],
    ['team_import_refused', 400, 'Listede hatalı satırlar var; hiçbir takım eklenmedi.'],
    ['own_entrant', 403, 'Kendi puanını yazamazsın; başka bir yönetici yazar.'],
    ['own_competitor', 403, 'Kendi puanını yazamazsın; başka bir yönetici yazar.'],
    ['reason_required', 400, 'Neden gerekli.'],
    ['invalid_points', 400, 'Puan en çok üç ondalıklı bir sayı olmalı.'],
    ['missing_field', 400, 'Katılımcı ve puan gerekli.'],
    ['unknown_entrant', 400, 'Bu kişi artık yarışmanın katılımcısı değil; sayfayı yenile.'],
    ['unknown_stage', 400, 'Yarışmanın bu aşaması bulunamadı; sayfayı yenile.'],
    [
      'competitor_exists',
      409,
      'Bu kişinin zaten yarışmacı kaydı var; "Eski yarışmacı kayıtları" listesinden aç. Listede yoksa silinmiştir; yöneticiye haber ver.',
    ],
  ])('says %s in Turkish', (code, status, message) => {
    expect(
      coreProblemMessage(
        new ProblemError(status, 'Conflict', { code, detail: 'An English sentence.' }),
        'x',
      ),
    ).toBe(message);
  });
});

describe('coreProblemMessage with what core says to fix', () => {
  it.each<[string, number, Record<string, unknown>, string]>([
    ['invalid_id', 400, { param: 'eventId' }, 'Bağlantı geçersiz (etkinlik); listeden yeniden aç.'],
    ['invalid_id', 400, { param: 'checkInId' }, 'Bağlantı geçersiz; listeden yeniden aç.'],
    [
      'invalid_query',
      400,
      { param: 'template' },
      'Seçim geçersiz (şablon); sayfayı yenileyip tekrar dene.',
    ],
    [
      'invalid_query',
      400,
      { param: 'season' },
      'Seçim geçersiz (yıl); sayfayı yenileyip tekrar dene.',
    ],
    ['invalid_query', 400, { param: 'include' }, 'Seçim geçersiz; sayfayı yenileyip tekrar dene.'],
    [
      'invalid_body',
      400,
      {},
      'Gönderilen bilgiler okunamadı; alanları denetle, sürerse sayfayı yenile.',
    ],
    [
      'body_too_large',
      413,
      { max: 16384 },
      'Gönderilen bilgiler çok uzun (en çok 16 KB); kısaltıp tekrar dene.',
    ],
    ['body_too_large', 413, {}, 'Gönderilen bilgiler çok uzun; kısaltıp tekrar dene.'],
    ['cancel_reason_too_long', 400, { max: 500 }, 'İptal açıklaması en çok 500 karakter olabilir.'],
    ['field_required', 400, { field: 'location' }, 'Konum gerekli.'],
    ['field_required', 400, { field: 'ownerTeam' }, 'Sahip ekip gerekli.'],
    ['field_required', 400, { field: 'posterId' }, 'Video kapağı gerekli.'],
    ['workspace_invalid', 400, { field: 'dueAt' }, 'Son tarih geçersiz; düzeltip tekrar dene.'],
    [
      'workspace_invalid',
      400,
      { field: 'version' },
      'Gönderilen bilgiler geçersiz; alanları denetle.',
    ],
    ['workspace_invalid', 400, {}, 'Değişen bir şey yok.'],
    [
      'short_url_invalid',
      400,
      { reason: 'url_invalid' },
      'Hedef adres geçersiz; https:// ile başlayan tam adresi yaz.',
    ],
    [
      'short_url_invalid',
      400,
      { reason: 'alias_invalid' },
      'İstek geçersiz. Girdiklerini denetleyip tekrar dene.',
    ],
    ['field_required', 400, { field: 'newField' }, 'Zorunlu bir alan boş; alanları denetle.'],
    [
      'field_not_nullable',
      400,
      { field: 'ranked' },
      '"Sıralamalı" ayarı boş gönderildi; sayfayı yenileyip tekrar kaydet.',
    ],
    [
      'field_not_nullable',
      400,
      { field: 'newField' },
      'Bir ayar boş gönderildi; sayfayı yenileyip tekrar kaydet.',
    ],
    [
      'walk_in_rate_limited',
      429,
      { retryAfterSeconds: 240 },
      'Çok fazla kayıt; 4 dakika sonra dene.',
    ],
    ['walk_in_rate_limited', 429, {}, 'Çok fazla kayıt; biraz sonra dene.'],
    [
      'guest_apply_rate_limited',
      429,
      { retryAfterSeconds: 30 },
      'Çok fazla kayıt; 30 saniye sonra dene.',
    ],
    [
      'skypass_wallet_rate_limited',
      429,
      { retryAfterSeconds: 60 },
      'Bu SkyPass ile çok fazla yanlış kod okundu; 1 dakika sonra dene.',
    ],
    [
      'certificate_rule_invalid',
      400,
      { reason: 'unknown_rule' },
      'Sertifika kuralı geçersiz; listeden yeniden seç.',
    ],
    [
      'certificate_rule_invalid',
      400,
      { reason: 'min_count_too_low' },
      'Sertifika için en az 1 oturum istenmeli.',
    ],
    [
      'certificate_rule_invalid',
      400,
      { reason: 'ratio_read_only' },
      'Oran kuralı artık seçilemez; "Oturum sayısı" kuralını seç.',
    ],
    [
      'certificate_rule_invalid',
      400,
      { reason: 'ratio_out_of_range' },
      "Katılım oranı 0'dan büyük, en çok 1 olmalı.",
    ],
    [
      'certificate_flags_invalid',
      400,
      { reason: 'missing_flag' },
      'Bir oturumun Sayılır ya da Zorunlu işareti eksik; sayfayı yenileyip tekrar kaydet.',
    ],
    [
      'certificate_flags_invalid',
      400,
      { reason: 'required_not_counted' },
      'Zorunlu oturum sayılmalı.',
    ],
    [
      'session_list_invalid',
      400,
      { reason: 'duplicate_id' },
      'Bir oturum listede iki kez var; sayfayı yenileyip tekrar kaydet.',
    ],
    [
      'session_list_invalid',
      400,
      { reason: 'invalid_session' },
      'Listedeki bir oturum silinmiş ya da başka bir etkinliğe ait; sayfayı yenileyip tekrar kaydet.',
    ],
    ['competition_invalid', 400, { reason: 'name_required' }, 'Ad gerekli.'],
    [
      'competition_invalid',
      400,
      { reason: 'entrant_person_unknown' },
      'Bu katılımcı serinin öteki yarışmalarındaki kayıtlarla eşlenemiyor; adını yarışmanın kendi sayfasından gizle.',
    ],
    ['competition_invalid', 400, { reason: 'name_too_long' }, 'Ad en çok 200 karakter olabilir.'],
    [
      'competition_invalid',
      400,
      { reason: 'description_too_long' },
      'Açıklama en çok 5000 karakter olabilir.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'reason_too_long' },
      'Neden en çok 1000 karakter olabilir.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'team_mode_unavailable' },
      'Takımlı yarışma henüz açılamıyor; bireysel yarışma oluştur.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'entrant_mode_invalid' },
      'Katılım biçimi geçersiz; sayfayı yenileyip tekrar dene.',
    ],
    ...(
      [
        [
          'team_size_invalid',
          'Üye sayılarını 1 ile 100 arasında yaz; en azı en çoğundan büyük olamaz.',
        ],
        ['entrant_kind_invalid', 'Katılımcı türü geçersiz; sayfayı yenileyip tekrar dene.'],
        ['team_name_required', 'Takımın adını yaz.'],
        ['team_name_too_long', 'Takım adı en çok 100 karakter olabilir.'],
        ['team_name_invalid', 'Takım adında geçersiz bir karakter var; adı yeniden yaz.'],
        [
          'team_empty',
          'Takımda en az bir kişi kalmalı. Son üyeyi çıkarmak için önce takımı yarışmadan çek.',
        ],
        ['entrant_not_team', 'Bu katılımcı takım değil; sayfayı yenile.'],
        ['ticket_not_member', 'Çıkarılacak kişi artık bu takımda değil; sayfayı yenile.'],
        [
          'import_columns_missing',
          'Listede takım ve e-posta sütunu bulunamadı. İlk satıra "Takım;E-posta" yaz.',
        ],
      ] as const
    ).map(([reason, message]): [string, number, Record<string, unknown>, string] => [
      'competition_invalid',
      400,
      { reason },
      message,
    ]),
    ['competition_invalid', 400, { reason: 'ticket_list_empty' }, 'Önce kişi seç.'],
    [
      'competition_invalid',
      400,
      { reason: 'series_needs_rank_points' },
      'Puanı eksiye inebilen yarışma, puanları toplayan seride olmaz; serinin toplama kuralı olarak "Sıraya göre puan" seç.',
    ],
    ['competition_invalid', 400, { reason: 'award_title_required' }, 'Ödülün adını yaz.'],
    [
      'competition_invalid',
      400,
      { reason: 'award_ranks_invalid' },
      'Dereceleri 1 ile 10000 arasında yaz; son derece ilk dereceden küçük olamaz.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'too_many_awards' },
      'Bir yarışmada arşivdekilerle en çok 100 ödül olabilir.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'too_many_tickets' },
      'Tek seferde en çok 500 kişi eklenir; bölerek ekle.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'ticket_id_required' },
      'Seçim geçersiz; sayfayı yenileyip kişileri yeniden seç.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'duplicate_ticket' },
      'Aynı kişi iki kez seçilmiş; sayfayı yenileyip yeniden seç.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'ticket_invalid' },
      'Seçilenlerden birinin bu etkinlikte geçerli bileti yok; sayfayı yenileyip yeniden seç.',
    ],
    ['competition_invalid', 400, { reason: 'stage_not_manual' }, 'Bu aşamaya elle puan yazılmaz.'],
    [
      'competition_invalid',
      400,
      { reason: 'too_many_scores' },
      'Tek seferde en çok 500 puan yazılır; bölerek yaz.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'candidate_query_too_long' },
      'Arama en çok 100 karakter olabilir.',
    ],
    [
      'certificate_rule_invalid',
      400,
      { reason: 'new_reason' },
      'Sertifika kuralı geçersiz; kuralı denetle.',
    ],
    ['certificate_flags_invalid', 400, {}, 'Oturumların Sayılır ve Zorunlu işaretlerini denetle.'],
    [
      'session_list_invalid',
      400,
      { reason: 'id_required' },
      'Oturum listesi geçersiz; sayfayı yenileyip tekrar kaydet.',
    ],
    [
      'competition_invalid',
      400,
      { reason: 'invalid_input' },
      'Yarışma bilgileri geçersiz; alanları denetleyip tekrar dene.',
    ],
  ])('words %s (%i) %j', (code, status, fields, message) => {
    expect(coreProblemMessage(problem(status, code, fields), 'x')).toBe(message);
  });
});

/**
 * The codes of core docs/problem-codes.md on the routes the panel calls. A new code there is added
 * here first: without a sentence of its own it would read as its bare status.
 */
const DOCUMENTED: Record<number, string> = {
  400: `
    invalid_id invalid_body invalid_query
    field_required field_not_nullable event_status_invalid feedback_mode_invalid entry_mode_invalid
    copy_fields_required cancel_reason_too_long
    certificate_rule_invalid certificate_flags_invalid session_list_invalid
    ticket_id_required ticket_invalid attendance_rule_required resend_scope_invalid
    template_from_invalid template_id_required template_binding_invalid binding_scope_invalid
    binding_scope_key_invalid template_award_title_missing
    competition_invalid team_import_refused import_refused file_required file_unreadable reason_required invalid_points missing_field unknown_entrant unknown_stage
    guest_fields_required door_query_required door_target_invalid session_not_in_event
    request_key_too_long ticket_query_required user_id_invalid email_invalid phone_invalid
    grade_invalid university_too_long department_too_long
    event_invalid ticket_request_invalid certificate_invalid workspace_invalid`,
  403: 'own_competitor own_entrant event_closed session_closed',
  409: `
    competitor_exists account_not_active event_archived event_not_published event_cancelled
    competition_conflict competition_status ticket_taken score_changed
    entrant_mode entrants_exist team_name_taken
    import_changed nothing_to_import import_reverted
    result_changed nothing_to_publish result_outdated award_published award_not_granted
    stage_overlap stage_advanced stage_has_weight first_stage no_next_stage nobody_advances
    advance_changed last_stage_empty
    certificate_replaced
    series_owner_mismatch series_changed
    already_checked_in ambiguous_match ticket_cancelled ticket_waitlisted event_full
    ticket_notification_off ticket_holder_erased ticket_checked_in ticket_in_competition
    event_ended registration_closed feedback_no_attendees`,
  404: 'series_not_found period_not_found award_not_found import_not_found stage_not_found',
  413: 'body_too_large import_too_large import_too_many_rows import_too_many_columns',
  422: 'no_mail_recipients',
  429: 'walk_in_rate_limited ticket_resend_rate_limited certificate_resend_rate_limited resend_too_soon',
  502: 'mail_upstream_refused',
  503: 'mail_unavailable certificate_mail_unavailable',
};

it.each(
  Object.entries(DOCUMENTED).flatMap(([status, codes]) =>
    codes
      .trim()
      .split(/\s+/)
      .map((code): [string, number] => [code, Number(status)]),
  ),
)('has a sentence of its own for %s (%i)', (code, status) => {
  const unknown = coreProblemMessage(problem(status, 'a_code_the_panel_does_not_know'), 'x');
  expect(coreProblemMessage(problem(status, code), 'x')).not.toBe(unknown);
});

describe.each([
  ['ticket_resend_rate_limited', 'Bu bilet'],
  ['certificate_resend_rate_limited', 'Bu sertifika'],
])('the limit of a mail sent again (%s)', (code, what) => {
  it.each([
    [`${what} son bir saatte 3 kez gönderildi.`, 1500, '25 dakika sonra tekrar dene.'],
    [`${what} son 24 saatte 6 kez gönderildi.`, 3600, '1 saat sonra tekrar dene.'],
    [undefined, undefined, 'Daha sonra tekrar dene.'],
  ])('says which one was met, and the wait core gives: %s', (detail, retryAfterSeconds, wait) => {
    const refused = new ProblemError(429, 'Too Many Requests', {
      code,
      detail,
      fields: { retryAfterSeconds },
    });
    expect(coreProblemMessage(refused, 'x')).toBe(
      `${detail ?? `${what} çok sık gönderildi (saatte 3, günde 6).`} ${wait}`,
    );
  });
});

describe('coreProblemMessage for the role rules', () => {
  it('says each placement reason in Turkish, never core English detail', () => {
    const message = coreProblemMessage(problem(409, 'role_placement', { reason: 'team' }));
    expect(message).toContain('Ekip ya da alt ekip grubuna rol verilmez');
    expect(message).not.toContain('Core detail');
  });

  it('says the rule itself for a placement without a known reason', () => {
    expect(coreProblemMessage(problem(409, 'role_placement', { reason: 'new_reason' }))).toContain(
      'Roller yalnız yönetim köküne',
    );
    expect(coreProblemMessage(problem(409, 'role_placement'))).toContain('Bu gruba rol verilemez');
  });

  it('names the group path for a direct role, and the console for Keycloak admin roles', () => {
    expect(coreProblemMessage(problem(403, 'direct_role_not_allowed'))).toContain(
      'Kişiye doğrudan rol verilmez',
    );
    expect(coreProblemMessage(problem(403, 'keycloak_admin_role'))).toContain('panelden verilmez');
    expect(coreProblemMessage(problem(403, 'keycloak_admin_group'))).toContain(
      'üyeliği panelden değişmez',
    );
  });
});

describe('groupWriteProblemMessage', () => {
  it('says a role group stays a leaf on a create', () => {
    expect(
      groupWriteProblemMessage(
        problem(409, 'role_placement', { reason: 'roles_group_not_leaf' }),
        'create',
        'Oluşturulamadı',
      ),
    ).toBe('Rol grubunun altına grup açılmaz; Roller altındaki rol grupları tek katmandır.');
  });

  it('puts the rename context before the placement reason on a save', () => {
    expect(
      groupWriteProblemMessage(
        problem(409, 'role_placement', { reason: 'area' }),
        'save',
        'Kaydedilemedi',
      ),
    ).toMatch(
      /^Yeni adla bu gruptaki roller kurala aykırı bir yere düşerdi: Alan grubuna rol verilmez/,
    );
  });

  it('names the records that keep a renamed Group from its new code', () => {
    expect(
      groupWriteProblemMessage(
        problem(409, 'code_in_use', { records: ['event', 'certificate'] }),
        'save',
        'Kaydedilemedi',
      ),
    ).toBe('Bu grubun koduna bağlı kayıt var (etkinlik, sertifika); grup kodu değiştirilemez.');
    expect(
      groupWriteProblemMessage(
        problem(409, 'code_in_use', { records: ['certificate_font'] }),
        'save',
        'Kaydedilemedi',
      ),
    ).toBe('Bu grubun koduna bağlı kayıt var (sertifika yazı tipi); grup kodu değiştirilemez.');
    expect(groupWriteProblemMessage(problem(409, 'code_in_use'), 'save', 'Kaydedilemedi')).toBe(
      'Bu grubun koduna bağlı kayıt var; grup kodu değiştirilemez.',
    );
  });

  it('reads any other refusal as coreProblemMessage', () => {
    expect(groupWriteProblemMessage(problem(409, 'name_taken'), 'save', 'Kaydedilemedi')).toContain(
      'Bu ad başka bir grupta',
    );
  });

  it('names what a publish is missing', () => {
    expect(
      coreProblemMessage(
        new ProblemError(400, 'Bad Request', {
          code: 'event_incomplete',
          fields: { missing: ['location', 'startDate'] },
        }),
        'x',
      ),
    ).toBe('Yayınlamak için eksik: konum, başlangıç tarihi.');
  });

  it('names the e-mail columns an import cannot choose between', () => {
    expect(
      coreProblemMessage(
        new ProblemError(400, 'Bad Request', {
          code: 'import_ambiguous_email_column',
          fields: { columns: ['E-posta', 'Okul e-postası'] },
        }),
        'x',
      ),
    ).toBe('Birden fazla e-posta sütunu var: E-posta, Okul e-postası. Birini silip yeniden yükle.');
    expect(
      coreProblemMessage(
        new ProblemError(400, 'Bad Request', { code: 'import_ambiguous_email_column' }),
        'x',
      ),
    ).toBe('Birden fazla e-posta sütunu var. Birini silip yeniden yükle.');
  });
});

describe('forms_access_denied (core docs/form-respondents.md)', () => {
  it('says the person may not use a form they are not on the team of in Forms', () => {
    expect(coreProblemMessage(problem(403, 'forms_access_denied'), 'x')).toBe(
      'Bu forma erişimin yok.',
    );
    expect(coreProblemMessage(problem(503, 'forms_unavailable'), 'x')).toBe(
      'Forms yanıt vermedi. Biraz sonra dene.',
    );
  });
});

describe('form_in_use (ADR 0069)', () => {
  const formId = '0b6f1c1e-6a39-4d0f-9d0c-3a8c5d1e2f00';
  const named = problem(409, 'form_in_use', {
    formId,
    event: { id: 'e9', name: 'Gecekodu 2025', status: 'published' },
  });

  it('names the event that holds the form when core says it', () => {
    expect(coreProblemMessage(named, 'x')).toBe(
      'Bu form şu etkinlikte kullanılıyor: Gecekodu 2025.',
    );
    expect(formInUseOf(named)).toEqual({ formId, event: { id: 'e9', name: 'Gecekodu 2025' } });
  });

  it('says only that the form is elsewhere when core names no event', () => {
    const unnamed = problem(409, 'form_in_use', { formId });
    expect(coreProblemMessage(unnamed, 'x')).toBe(
      'Bu form başka bir yerde kullanılıyor; başka bir form seç.',
    );
    expect(formInUseOf(unnamed)).toEqual({ formId });
    // An older core sends no form: nothing to point at
    expect(formInUseOf(problem(409, 'form_in_use'))).toBeNull();
    expect(formInUseOf(problem(409, 'name_taken', { formId }))).toBeNull();
  });

  it('matches the refused form in a slot address, whatever its case', () => {
    const inUse = formInUseOf(named);
    expect(isFormInUse(`https://forms.example.test/${formId.toUpperCase()}`, inUse)).toBe(true);
    expect(isFormInUse('https://forms.example.test/other', inUse)).toBe(false);
    expect(isFormInUse('', inUse)).toBe(false);
    expect(isFormInUse(`https://forms.example.test/${formId}`, null)).toBe(false);
  });
});

describe('an archived Event: its restore and its door', () => {
  it('says a refused restore is YK’s, not a delete', () => {
    expect(eventRestoreProblemMessage(problem(409, 'event_not_draft'), 'x')).toBe(
      'Yayımlanmış ya da iptal edilmiş etkinliği yalnız YK geri getirir.',
    );
    expect(eventRestoreProblemMessage(problem(409, 'event_not_cancelled'), 'x')).toBe(
      'Etkinlik iptal edilmemiş.',
    );
    expect(eventRestoreProblemMessage(new Error('boom'), 'Geri getirilemedi')).toBe(
      'Geri getirilemedi',
    );
  });

  it('names why the door is closed', () => {
    expect(coreProblemMessage(problem(403, 'event_closed', { reason: 'event_archived' }))).toBe(
      'Etkinlik arşivlenmiş.',
    );
    expect(coreProblemMessage(problem(403, 'event_closed', { reason: 'event_ended' }))).toBe(
      'Etkinlik bitmiş.',
    );
    expect(coreProblemMessage(problem(403, 'event_closed'))).toBe('Etkinlik girişe kapalı.');
  });
});

describe('owner team refusals', () => {
  it.each([
    ['privileged_team', 'Yönetim grupları (BASKAN gibi) sahip ekip olamaz; listeden bir ekip seç.'],
    [
      'unknown_team',
      'Bu ad bir ekip değil (lider grubu ya da bilinmeyen kod); listeden bir ekip seç.',
    ],
    ['invalid_code', 'Sahip ekip bir ekip kodu olmalı (ör. WEBLAB); listeden seç.'],
  ])('words %s for an Event and a certificate record alike', (reason, message) => {
    for (const code of ['event_owner_team_invalid', 'owner_team_invalid']) {
      expect(
        coreProblemMessage(new ProblemError(400, 'Bad Request', { code, fields: { reason } }), 'x'),
      ).toBe(message);
    }
  });

  it('says the Team list could not be read', () => {
    expect(
      coreProblemMessage(
        new ProblemError(503, 'Service Unavailable', { code: 'directory_unavailable' }),
        'x',
      ),
    ).toBe('Ekip listesi okunamadı; biraz sonra tekrar dene.');
  });
});

describe('a Team’s own texts and logo', () => {
  const refusal = (status: number, code: string, fields: Record<string, unknown> = {}) =>
    coreProblemMessage(new ProblemError(status, 'Refused', { code, fields }), 'x');

  it('names the field and its limit', () => {
    expect(
      refusal(400, 'team_profile_invalid', {
        field: 'descriptionEn',
        reason: 'too_long',
        max: 255,
      }),
    ).toBe('Açıklama (İngilizce) en çok 255 karakter olabilir.');
    expect(
      refusal(400, 'team_profile_invalid', {
        field: 'displayNameTr',
        reason: 'invalid_characters',
      }),
    ).toBe('Görünen ad (Türkçe): satır sonu, < ve > gibi karakterler kullanılamaz.');
  });

  it('names an attribute of the whole-map save, one without a field by its key', () => {
    expect(
      refusal(400, 'group_attribute_too_long', { attribute: 'description_tr', max: 255 }),
    ).toBe('Açıklama (Türkçe) en çok 255 karakter olabilir.');
    expect(refusal(400, 'group_attribute_too_long', { attribute: 'slack_channel', max: 255 })).toBe(
      'slack_channel en çok 255 karakter olabilir.',
    );
  });

  it('words a logo core does not take', () => {
    expect(refusal(422, 'media_not_square', { mediaId: 'm1', role: 'team_logo' })).toBe(
      'Logo kare olmalı.',
    );
    expect(
      refusal(422, 'media_purpose_mismatch', { purpose: 'event_cover', role: 'team_logo' }),
    ).toBe(
      'Bu dosya Etkinlik kapağı için yüklenmiş; ekip logosu olarak kullanılamaz. Dosyayı bu alan için yeniden yükle.',
    );
  });
});
