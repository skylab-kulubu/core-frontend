import { ProblemError } from '@/lib/api/core';
import type { EventMessageStatus } from '@/lib/api/event-messages';
import {
  audienceLine,
  isMessageLog,
  messageLength,
  messageProblem,
  messageReach,
  messagesShut,
  messageTextFits,
} from '@/lib/event-messages';

const problem = (status: number, code: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'Core title', { code, detail: 'Core detail.', fields });

describe('messageTextFits', () => {
  it('counts characters as core does and wants something visible', () => {
    expect(messageLength('Çay 🎉')).toBe(5);
    expect(messageTextFits('🎉'.repeat(80), 80)).toBe(true);
    expect(messageTextFits('a'.repeat(81), 80)).toBe(false);
    expect(messageTextFits(' \n ', 80)).toBe(false);
  });
});

describe('messagesShut', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');

  it('takes a message until seven days after the end', () => {
    expect(messagesShut({ status: 'published', endDate: '2026-12-03T12:00:01Z' }, now)).toBeNull();
    expect(messagesShut({ status: 'published', endDate: '2026-12-03T12:00:00Z' }, now)).toMatch(
      /7 günden fazla/,
    );
  });

  it('takes one for an undated event, none for a cancelled or draft one', () => {
    expect(messagesShut({ status: 'published' }, now)).toBeNull();
    expect(messagesShut({ status: 'cancelled' }, now)).toMatch(/iptal edildi/);
    expect(messagesShut({ status: 'draft' }, now)).toMatch(/yayında değil/);
  });
});

describe('messageReach', () => {
  const counts = { people: 124, guests: 12, emailOff: 5 };
  const reach = (status: EventMessageStatus, some = counts) =>
    messageReach({ status, counts: some });

  it('says nothing before the delivery starts', () => {
    expect(reach('queued')).toBeNull();
    expect(reach('cancelled')).toBeNull();
    expect(messageReach({ status: 'sent' })).toBeNull();
  });

  it('counts the people, the guests among them and the closed e-mails', () => {
    expect(reach('sent')).toBe('124 kişi · 12 misafir · 5 kişinin e-postası kapalı');
    expect(reach('sending', { people: 3, guests: 0, emailOff: 0 })).toBe('3 kişi');
  });

  it('says how far a failed one got', () => {
    expect(reach('failed')).toBe('124 kişiye gitti, kalanlara gönderilemedi.');
    expect(reach('failed', { people: 0, guests: 0, emailOff: 0 })).toBe('Kimseye gitmedi.');
  });
});

it('names the audience in one order', () => {
  expect(audienceLine(['waitlisted', 'active'])).toBe('Kayıtlılar, Bekleme listesi');
});

it("does not take a ticket holder's own messages for the log", () => {
  expect(isMessageLog([{ id: 'm1', title: 'Salon', body: '' }])).toBe(false);
  expect(isMessageLog([])).toBe(true);
});

describe('messageProblem', () => {
  it.each([
    [400, 'event_message_statement_required', /yalnız bu etkinlikle ilgili/],
    [403, 'forbidden', /yetkin yok/],
    [404, 'not_found', /kapalı/],
    [409, 'event_ended', /mesaj gönderilemez/],
    [409, 'event_cancelled', /iptal edilmiş/],
    [409, 'event_not_published', /yayımlanmadı/],
    [409, 'event_message_no_recipients', /kimse yok/],
    [409, 'event_message_already_sending', /Geri alma süresi doldu/],
    [429, 'event_message_rate_limited', /en çok 5 mesaj/],
    [503, 'event_message_directory_unavailable', /Alıcılar şu an okunamıyor/],
  ])('explains %i %s', (status, code, text) => {
    expect(messageProblem(problem(status, code), 'Olmadı')).toMatch(text);
  });

  it('names the fields core refused', () => {
    expect(
      messageProblem(
        problem(400, 'event_message_invalid', { fields: ['title', 'body'] }),
        'Olmadı',
      ),
    ).toBe(
      'Başlık tek satır ve en çok 80 karakter olmalı. Mesaj boş olamaz ve en çok 1000 karakter olabilir.',
    );
    expect(messageProblem(problem(400, 'event_message_invalid'), 'Olmadı')).toMatch(/geçersiz/);
  });
});
