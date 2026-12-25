import { ProblemError } from '@/lib/api/core';
import {
  countsOf,
  extensionDue,
  extensionOf,
  fileRefusal,
  refusalMessage,
  scoreValue,
  taskBody,
  taskPhase,
  taskProblemMessage,
  taskStateLabel,
  uploadFailure,
  validLink,
  type TaskForm,
} from '@/lib/team-tasks';

const NOW = new Date('2026-12-02T09:00:00Z');

function form(over: Partial<TaskForm> = {}): TaskForm {
  return {
    title: 'Hafta 3 ödevi',
    description: '',
    dueLocal: '2026-12-08T23:59',
    closeLocal: '',
    submissionType: 'file',
    maxScore: '',
    leadersIncluded: false,
    scope: [],
    named: false,
    people: [],
    moduleId: '',
    ...over,
  };
}

describe('a task written', () => {
  it('sends every field of a draft, the due and close as Istanbul times', () => {
    const result = taskBody(form({ closeLocal: '2026-12-10T23:59', maxScore: '10' }), {
      published: false,
      now: NOW,
    });
    expect(result).toEqual({
      body: {
        title: 'Hafta 3 ödevi',
        description: '',
        dueAt: '2026-12-08T20:59:00.000Z',
        closeAt: '2026-12-10T20:59:00.000Z',
        submissionType: 'file',
        maxScore: 10,
        leadersIncluded: false,
        scope: [],
        people: [],
      },
    });
  });

  it('sends only the title, description, due and close of a published task', () => {
    const result = taskBody(form({ maxScore: '10', scope: ['cv'] }), { published: true, now: NOW });
    expect(result).toEqual({
      body: {
        title: 'Hafta 3 ödevi',
        description: '',
        dueAt: '2026-12-08T20:59:00.000Z',
        closeAt: null,
      },
    });
  });

  it('says what is wrong', () => {
    const check = (over: Partial<TaskForm>) => taskBody(form(over), { published: false, now: NOW });
    expect(check({ title: '  ' })).toEqual({ error: 'Başlık yaz.' });
    expect(check({ dueLocal: '' })).toEqual({ error: 'Son tarihi yaz.' });
    expect(check({ dueLocal: '2026-12-01T10:00' })).toEqual({
      error: 'Son tarih gelecekte olmalı.',
    });
    expect(check({ closeLocal: '2026-12-07T10:00' })).toEqual({
      error: 'Kapanış son tarihten önce olamaz.',
    });
    expect(check({ maxScore: '0' })).toEqual({
      error: 'Puan 1 ile 1000 arasında tam sayı olmalı.',
    });
    expect(check({ maxScore: '2.5' })).toEqual({
      error: 'Puan 1 ile 1000 arasında tam sayı olmalı.',
    });
    expect(check({ named: true })).toEqual({ error: 'En az bir kişi seç.' });
    // A published task's due may be moved into the past (core decides)
    expect(
      'body' in taskBody(form({ dueLocal: '2026-12-01T10:00' }), { published: true, now: NOW }),
    ).toBe(true);
  });

  it('names people only when the task is for them alone', () => {
    const named = taskBody(form({ named: true, people: ['u1'] }), { published: false, now: NOW });
    expect('body' in named && named.body.people).toEqual(['u1']);
    const all = taskBody(form({ named: false, people: ['u1'] }), { published: false, now: NOW });
    expect('body' in all && all.body.people).toEqual([]);
  });
});

describe('an extension', () => {
  const task = { dueAt: '2026-12-08T20:59:00Z' };

  it('is shown only when it is later than the task’s due', () => {
    expect(extensionOf({ extendedDueAt: null }, task)).toBeNull();
    expect(extensionOf({ extendedDueAt: '2026-12-12T20:59:00Z' }, task)).toBe(
      '2026-12-12T20:59:00Z',
    );
    // The task's due moved past it: core may still answer the old one
    expect(extensionOf({ extendedDueAt: '2026-12-05T20:59:00Z' }, task)).toBeNull();
    expect(extensionOf({ extendedDueAt: '2026-12-08T20:59:00Z' }, task)).toBeNull();
  });

  it('for everyone is after the task’s due; for one person not before it; ahead either way', () => {
    expect(extensionDue('2026-12-08T23:59', task, NOW, true)).toEqual({
      error: 'Yeni son tarih görevin son tarihinden sonra olmalı.',
    });
    expect(extensionDue('2026-12-08T23:59', task, NOW, false)).toEqual({
      dueAt: '2026-12-08T20:59:00.000Z',
    });
    expect(extensionDue('2026-12-12T23:59', task, NOW, true)).toEqual({
      dueAt: '2026-12-12T20:59:00.000Z',
    });
    const past = { dueAt: '2026-11-01T20:59:00Z' };
    expect(extensionDue('2026-12-01T12:00', past, NOW, false)).toEqual({
      error: 'Yeni son tarih gelecekte olmalı.',
    });
    expect(extensionDue('', task, NOW, false)).toEqual({ error: 'Yeni son tarihi yaz.' });
  });
});

describe('a task’s phase', () => {
  it('is a draft, open until its due, past it, or archived', () => {
    const due = '2026-12-08T20:59:00Z';
    expect(taskPhase({ status: 'draft', dueAt: due }, NOW)).toBe('draft');
    expect(taskPhase({ status: 'published', dueAt: due }, NOW)).toBe('open');
    expect(taskPhase({ status: 'published', dueAt: '2026-12-01T20:59:00Z' }, NOW)).toBe('past');
    expect(
      taskPhase({ status: 'published', dueAt: due, archivedAt: '2026-12-01T00:00:00Z' }, NOW),
    ).toBe('archived');
  });
});

describe('a submission', () => {
  it('sends no bare notebook, no other type and nothing over 50 MB', () => {
    expect(fileRefusal({ name: 'odev.ipynb', size: 10 })).toBe(
      "Notebook'u (.ipynb) ZIP içinde gönder.",
    );
    expect(fileRefusal({ name: 'odev.exe', size: 10 })).toBe(
      'Yalnız PDF, JPEG, PNG, DOCX ya da ZIP yüklenebilir.',
    );
    expect(fileRefusal({ name: 'veri.zip', size: 51 * 1024 * 1024 })).toMatch(/en çok 50 MB/);
    expect(fileRefusal({ name: 'rapor.PDF', size: 1024 })).toBeNull();
  });

  it('tells a ZIP that does not open from a type not taken', () => {
    const refused = new ProblemError(415, 'Unsupported Media Type', {
      code: 'media_type_not_allowed',
    });
    expect(uploadFailure(refused, { name: 'odev.zip' })).toBe(
      'ZIP açılamadı. Dosyayı yeniden sıkıştırıp yükle.',
    );
    expect(uploadFailure(refused, { name: 'odev.png' })).toMatch(/notebook'u ZIP içinde gönder/);
  });

  it('takes http(s) links of at most 500 characters', () => {
    expect(validLink('https://github.com/ornek/cnn')).toBe(true);
    expect(validLink('github.com/ornek')).toBe(false);
    expect(validLink('ftp://example.com')).toBe(false);
    expect(validLink(`https://example.com/${'a'.repeat(500)}`)).toBe(false);
  });

  it('says why it is closed', () => {
    expect(refusalMessage('submission_closed', { closeAt: '2026-12-01T20:59:00Z' }, NOW)).toBe(
      'Teslim 1 Aralık 23:59 kapandı.',
    );
    expect(refusalMessage('assignment_excused')).toBe('Bu görevden muafsın.');
    expect(refusalMessage('assignment_accepted')).toBe('Teslimin kabul edildi.');
    expect(refusalMessage('not_in_scope')).toMatch(/kapsamında değilsin/);
    expect(refusalMessage('task_not_open')).toBe('Görev şu an teslim almıyor.');
  });
});

describe('a review', () => {
  it('takes a whole score from 0 to the maximum, or none', () => {
    expect(scoreValue('', 10)).toEqual({ score: null });
    expect(scoreValue('0', 10)).toEqual({ score: 0 });
    expect(scoreValue('11', 10)).toEqual({ error: 'Puan 0 ile 10 arasında tam sayı olmalı.' });
  });

  it('sends the reviewer to the new version when one came meanwhile', () => {
    const changed = new ProblemError(409, 'Conflict', { code: 'submission_changed' });
    expect(taskProblemMessage(changed, 'x')).toMatch(/yeni bir sürüm geldi/);
  });

  it('writes an accepted one with its score', () => {
    expect(taskStateLabel({ state: 'accepted', score: 9 }, 10)).toBe('Kabul · 9');
    expect(taskStateLabel({ state: 'accepted', score: null }, null)).toBe('Kabul edildi');
    expect(taskStateLabel({ state: 'late', score: null }, 10)).toBe('Geç teslim');
  });
});

describe('the counts of the lines read', () => {
  it('counts each state, out-of-scope lines apart', () => {
    const counts = countsOf([
      { state: 'submitted', outOfScope: false },
      { state: 'submitted', outOfScope: false },
      { state: 'missing', outOfScope: false },
      { state: 'accepted', outOfScope: true },
    ]);
    expect(counts).toMatchObject({
      submitted: 2,
      missing: 1,
      accepted: 0,
      outOfScope: 1,
      total: 3,
    });
  });
});
