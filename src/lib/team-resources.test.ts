import { ProblemError } from '@/lib/api/core';
import {
  newResourceBody,
  parseTags,
  resourceChanges,
  resourceFileRefusal,
  resourceForm,
  fileState,
  resourceLine,
  resourceProblemMessage,
  resourceScopes,
  resourceUploadFailure,
  sameResource,
  tagsOf,
} from '@/lib/team-resources';
import { fileResource, noteResource, resource } from '@/test/team-learning';
import { summaryFor } from '@/test/team-tasks';

describe('tags', () => {
  it('are typed with commas, with or without a #, each once', () => {
    expect(parseTags('#cnn, CNN ,, veri seti,#')).toEqual(['cnn', 'veri seti']);
    // Letters that only look alike are two tags
    expect(parseTags('acı, açı')).toEqual(['acı', 'açı']);
  });
  it('of the library are offered once, in order', () => {
    expect(tagsOf([{ tags: ['şablon', 'cnn'] }, { tags: ['CNN', 'zip'] }])).toEqual([
      'cnn',
      'şablon',
      'zip',
    ]);
  });
});

describe('what a resource says under its title', () => {
  it('is its address, its file with the scan, or its beginning', () => {
    expect(resourceLine(resource())).toBe('cs231n.github.io/');
    expect(resourceLine(noteResource({ excerpt: 'Bir\n\niki' }))).toBe('Bir iki');
    expect(resourceLine(noteResource({ excerpt: '# Kurulum\n\n**venv** aç, `C#` değil' }))).toBe(
      'Kurulum venv aç, C# değil',
    );
    expect(resourceLine(fileResource())).toMatch(/^cnn\.pptx · /);
    const file = { ...fileResource().file!, scan: 'pending' as const };
    expect(fileState(fileResource())).toBeNull();
    expect(fileState(fileResource({ file }))).toBe('taranıyor');
    expect(fileState(fileResource({ file: { ...file, scan: 'rejected' } }))).toBe(
      'taramada reddedildi',
    );
    const removed = fileResource({ file: null, fileRemoved: true });
    expect(resourceLine(removed)).toBe('Saklama süresi doldu');
    expect(fileState(removed)).toBe('silindi');
  });
});

describe('who may add, and to which scopes', () => {
  const read = (...args: Parameters<typeof resourceScopes>) => {
    const scopes = resourceScopes(...args);
    return (
      scopes && [
        ...(scopes.can.manage ? ['whole'] : []),
        ...scopes.subTeams.filter((sub) => sub.canManage).map((sub) => sub.id),
      ]
    );
  };
  const closed = (role: 'member' | 'subteam_leader' | 'leader') => {
    const summary = summaryFor(role);
    return { ...summary, settings: { ...summary.settings, memberResources: false } };
  };
  it('is a member, to the whole Team and to their own Sub-teams', () => {
    expect(read(summaryFor('member'), [])).toEqual(['whole']);
    expect(read(summaryFor('member'), ['/UYELER/ARGE/AIRLAB/CV'])).toEqual(['whole', 'cv']);
    // A path that only begins alike is another Group
    expect(read(summaryFor('member'), ['/UYELER/ARGE/AIRLAB/CV2'])).toEqual(['whole']);
  });
  it('is only who manages, once the Team closes its library', () => {
    expect(read(closed('member'), ['/UYELER/ARGE/AIRLAB/CV'])).toBeNull();
    expect(read(closed('subteam_leader'), [])).toEqual(['cv']);
    expect(read(closed('leader'), [])).toEqual(['whole', 'cv', 'rl']);
  });
  it('is not a reader from outside the Team', () => {
    expect(read(summaryFor('reader'), ['/DK'])).toBeNull();
    expect(read(null, [])).toBeNull();
  });
});

describe('what the form sends', () => {
  const form = (over = {}) => ({ ...resourceForm(null, []), title: 'CS231n', ...over });

  it.each(['javascript:alert(1)', 'data:text/html,x', 'cs231n.github.io', ''])(
    'takes no link to %s',
    (url) => {
      expect(newResourceBody(form({ url }))).toEqual({
        error: 'Bağlantı http:// ya da https:// ile başlamalı (en çok 500 karakter).',
      });
    },
  );

  it('is only what its kind holds', () => {
    expect(newResourceBody(form({ url: ' https://a.b ', note: 'kaldı', tags: 'cnn' }))).toEqual({
      body: {
        kind: 'link',
        title: 'CS231n',
        url: 'https://a.b',
        tags: ['cnn'],
        moduleId: null,
        scope: [],
      },
    });
    expect(newResourceBody(form({ kind: 'note', note: ' ' }))).toEqual({ error: 'Notu yaz.' });
    expect(newResourceBody(form({ kind: 'file' }))).toEqual({ error: 'Dosyayı yükle.' });
    expect(newResourceBody(form({ kind: 'file', moduleId: 'm2' }), 'media-1')).toEqual({
      body: {
        kind: 'file',
        title: 'CS231n',
        tags: [],
        moduleId: 'm2',
        scope: [],
        mediaId: 'media-1',
      },
    });
  });

  it('keeps core’s limits on tags', () => {
    const tags = Array.from({ length: 11 }, (_, i) => `t${i}`).join(',');
    expect(newResourceBody(form({ url: 'https://a.b', tags }))).toEqual({
      error: 'En çok 10 etiket yazılabilir.',
    });
    expect(newResourceBody(form({ url: 'https://a.b', tags: 'a'.repeat(31) }))).toEqual({
      error: 'Etiket en çok 30 karakter olabilir.',
    });
  });

  it('is only what changed of a stored one', () => {
    const start = resourceForm(resource({ moduleId: 'm1', tags: ['cnn', 'ders'] }), []);
    expect(resourceChanges(start, start)).toEqual({ body: {} });
    expect(resourceChanges({ ...start, moduleId: '', tags: 'cnn' }, start)).toEqual({
      body: { moduleId: null, tags: ['cnn'] },
    });
  });

  it('is found again by its file, or by what it says', () => {
    const sent = { kind: 'file' as const, title: 'Başka', mediaId: 'media-1' };
    expect(sameResource(sent, fileResource())).toBe(true);
    const link = { kind: 'link' as const, title: 'CS231n', url: 'https://cs231n.github.io/' };
    expect(sameResource({ ...link, tags: ['cnn'] }, resource())).toBe(true);
    expect(sameResource({ ...link, url: 'https://baska' }, resource())).toBe(false);
  });
});

describe('a file', () => {
  it('of another type, or over 50 MB, is not sent', () => {
    expect(resourceFileRefusal({ name: 'ders.pptx', size: 10 })).toBeNull();
    expect(resourceFileRefusal({ name: 'ders.exe', size: 10 })).toMatch(/^Yalnız PDF/);
    expect(resourceFileRefusal({ name: 'ders.pdf', size: 51 * 1024 * 1024 })).toMatch(/50 MB/);
  });
  it('core refused says why', () => {
    expect(resourceUploadFailure(new ProblemError(415, 'x'))).toMatch(/kabul edilmiyor/);
    expect(resourceUploadFailure(new ProblemError(413, 'x'))).toMatch(/çok büyük/);
  });
});

it('says what core refused', () => {
  const said = (code: string, fields = {}) =>
    resourceProblemMessage(new ProblemError(409, 'x', { code, fields }), 'Olmadı');
  expect(said('resources_closed')).toBe('Bu ekipte kaynakları yalnız yönetenler ekler.');
  expect(said('too_many_own_resources', { max: 100 })).toBe('En çok 100 kaynak ekleyebilirsin.');
  expect(said('media_scanning', { retryAfterSeconds: 5 })).toMatch(/5 saniye/);
  expect(said('module_invalid')).toBe('Seçilen modül artık yok ya da arşivde.');
});
