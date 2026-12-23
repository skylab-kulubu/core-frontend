import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import type { ImportPreview } from '@/lib/api/competition-imports';
import { saveBlob } from '@/lib/api/exports';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/exports', () => ({
  ...jest.requireActual('@/lib/api/exports'),
  saveBlob: jest.fn(),
}));
// jsdom reads and decodes no bytes; result-import.test.ts does
jest.mock('@/lib/result-import', () => ({
  ...jest.requireActual('@/lib/result-import'),
  heldFile: async (file: File) => (file.name === 'bozuk.csv' ? 'unreadable' : file),
}));

type Sent = { method: string; path: string; form: FormData | null; json: unknown; key?: string };
type Answer = { status: number; body: unknown } | 'lost';

const ok = (body: unknown, status = 200): Answer => ({ status, body });
const refuse = (status: number, code: string, fields = {}): Answer => ({
  status,
  body: { title: 'Core title', status, code, ...fields },
});

const PREVIEW: ImportPreview = {
  stageId: 'st1',
  format: 'csv',
  fileSha256: 'f',
  basedOn: 'd1',
  rows: 2,
  written: 2,
  entrants: [
    {
      entrantId: 'n1',
      kind: 'individual',
      displayName: 'Ada Lovelace',
      source: 'a***@example.com',
      rows: 1,
      points: 1500,
      externalRank: 1,
    },
    {
      entrantId: 'n2',
      kind: 'individual',
      displayName: 'Grace Hopper',
      source: 'g***@example.com',
      rows: 1,
      points: 1400,
      externalRank: 2,
    },
  ],
  refused: [],
  skipped: [],
  warnings: [],
};
const REFUSED = [
  { code: 'entrant_not_found', source: 'a***@example.com', line: 4, rows: 1 },
  { code: 'own_entrant', source: 'a***@example.com', line: 7, rows: 1 },
];
const IMPORT = {
  id: 'i1',
  competitionId: 'c1',
  stageId: 'st1',
  format: 'ctfd',
  fileSha256: 'f',
  rows: 1300,
  written: 1200,
  live: 1150,
  recordedAt: '2026-12-01T10:00:00Z',
};

describe('results from a file', () => {
  // jsdom has no PointerEvent; base-ui's Radio sends one on a click
  beforeAll(() => {
    if (!('PointerEvent' in window))
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  });
  const realFetch = global.fetch;
  let competition: Record<string, unknown>;
  let sent: Sent[];
  /** Answers by "METHOD path", first come first served; the last one stays. */
  let answers: Record<string, Answer[]>;

  const calls = (method: string, path: string) =>
    sent.filter((one) => one.method === method && one.path === `/v1/competitions/c1${path}`);
  const answer = (method: string, path: string, ...list: Answer[]) => {
    answers[`${method} /v1/competitions/c1${path}`] = list;
  };

  beforeEach(() => {
    jest.mocked(saveBlob).mockClear();
    let keys = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: () => `key-${++keys}`,
    });
    window.history.replaceState(null, '', '/events/e1/competition');
    sent = [];
    answers = {};
    competition = {
      id: 'c1',
      eventId: 'e1',
      ownerTeam: 'GECEKODU',
      name: 'CTF',
      description: '',
      entrantMode: 'individual',
      status: 'running',
      stages: [
        {
          id: 'st1',
          position: 1,
          strategy: 'manual',
          config: { tieChain: ['shared'] },
          configVersion: 4,
        },
      ],
      createdAt: '',
      updatedAt: '',
      can: { publish: true, assignStaff: false, archive: false },
    };
    answer('GET', '/imports', ok([]));
    answer(
      'GET',
      '/leaderboard',
      ok({
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: [
          {
            rank: null,
            entrantId: 'n1',
            displayName: 'Ada Lovelace',
            score: null,
            rawScore: null,
            entryId: null,
          },
        ],
      }),
    );
    for (const path of ['/entrants', '/entries', '/history', '/adjustments', '/staff'])
      answer('GET', path, ok([]));
    for (const path of ['/leaderboard.csv', '/leaderboard.csv?withEmail=true'])
      answer('GET', path, ok('Sıra;Ad'));
    global.fetch = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const path = url.slice(url.indexOf('/v1'));
      const method = init.method ?? 'GET';
      sent.push({
        method,
        path,
        form: init.body instanceof FormData ? init.body : null,
        json: typeof init.body === 'string' ? JSON.parse(init.body) : null,
        key: (init.headers as Record<string, string>)['Idempotency-Key'],
      });
      const list = answers[`${method} ${path}`];
      let found: Answer = refuse(404, 'route_not_found');
      if (path.startsWith('/v1/events/e1/competitions'))
        found = ok(path.includes('inactive') ? [] : [competition]);
      else if (list) found = list.length > 1 ? list.shift()! : list[0];
      if (found === 'lost') throw new TypeError('Failed to fetch');
      const { status, body } = found;
      return {
        ok: status < 300,
        status,
        headers: new Headers({ 'Content-Disposition': 'attachment; filename="ctf-siralama.csv"' }),
        text: async () => JSON.stringify(body),
        blob: async () => new Blob([String(body)]),
      } as Response;
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  async function show(props: Partial<React.ComponentProps<typeof CompetitionBoard>> = {}) {
    const user = userEvent.setup({ applyAccept: false });
    render(<CompetitionBoard eventId="e1" canManage {...props} />);
    await screen.findByText('Ada Lovelace');
    await waitFor(() => expect(calls('GET', '/imports').length).toBeGreaterThan(0));
    return user;
  }
  async function openDrawer(user: ReturnType<typeof userEvent.setup>) {
    await pickCommand(user, 'Dış sonuç içe aktar…');
    return screen.findByRole('dialog', { name: 'Dış sonuç içe aktar' });
  }
  const FILE = new File(['eposta;puan\nada@example.com;1500'], 'sonuc.csv', { type: 'text/csv' });
  async function previewed(user: ReturnType<typeof userEvent.setup>) {
    const drawer = await openDrawer(user);
    await user.upload(within(drawer).getByLabelText('Sonuç dosyası'), FILE);
    await within(drawer).findByText('Seçilen: sonuc.csv');
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    await within(drawer).findByRole('heading', { name: 'Önizleme' });
    return drawer;
  }
  const menuNames = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    return (await screen.findAllByRole('menuitem')).map((one) => one.textContent);
  };

  describe('who is offered it', () => {
    it('is drawn for who writes scores without a right on the event, but without the e-mails', async () => {
      const user = await show({ canManage: false });
      const names = await menuNames(user);
      expect(names).toContain('Dış sonuç içe aktar…');
      expect(names).toContain('CSV indir');
      expect(names).not.toContain('E-postalarla indir');
    });

    it.each(['draft', 'open', 'closed'])('is drawn when %s', async (status) => {
      competition.status = status;
      expect(await menuNames(await show())).toContain('Dış sonuç içe aktar…');
    });

    it('is not drawn once cancelled, whose ranking is still downloaded', async () => {
      competition.status = 'cancelled';
      const names = await menuNames(await show());
      expect(names).not.toContain('Dış sonuç içe aktar…');
      expect(names).toContain('CSV indir');
    });

    it('is not drawn over a core without `can`, which is not asked', async () => {
      delete competition.can;
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await screen.findByText('Ada Lovelace');
      const names = await menuNames(user);
      expect(names).not.toContain('Dış sonuç içe aktar…');
      expect(names).not.toContain('CSV indir');
      expect(calls('GET', '/imports')).toHaveLength(0);
    });

    it('is not drawn over a core that does not know the route', async () => {
      answer('GET', '/imports', refuse(404, 'route_not_found'));
      const names = await menuNames(await show());
      expect(names).not.toContain('Dış sonuç içe aktar…');
      expect(names).not.toContain('CSV indir');
      expect(screen.queryByText('İçe aktarılan sonuçlar')).not.toBeInTheDocument();
    });

    it('says that the imports could not be read, and asks again', async () => {
      answer('GET', '/imports', refuse(500, 'internal_error'), ok([IMPORT]));
      const user = await show();
      const card = (await screen.findByText('İçe aktarılan sonuçlar')).closest<HTMLElement>(
        '[data-slot=card]',
      )!;
      await user.click(within(card).getByRole('button', { name: 'Tekrar dene' }));
      expect(await screen.findByText(/1\.200 satır yazıldı/)).toBeInTheDocument();
    });

    it('gives who only reads the ranking as a file, and sees the past imports', async () => {
      competition.can = { publish: false, assignStaff: false, archive: false };
      answer('GET', '/imports', ok([IMPORT]));
      const user = await show({ canManage: false });
      await user.click(await screen.findByRole('button', { name: 'CSV indir' }));
      await waitFor(() =>
        expect(saveBlob).toHaveBeenCalledWith(expect.anything(), 'ctf-siralama.csv'),
      );
      expect(screen.queryByRole('button', { name: 'E-postalarla indir' })).not.toBeInTheDocument();
      expect(await screen.findByText(/bugün geçerli 1\.150/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /geri al/ })).not.toBeInTheDocument();
    });
  });

  it('downloads with the e-mails for who reads the tickets, by a command of its own', async () => {
    const user = await show({ canReadTickets: true });
    await pickCommand(user, 'CSV indir');
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(calls('GET', '/leaderboard.csv')).toHaveLength(1);
    expect(calls('GET', '/leaderboard.csv?withEmail=true')).toHaveLength(0);
    await pickCommand(user, 'E-postalarla indir');
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(2));
    expect(calls('GET', '/leaderboard.csv?withEmail=true')).toHaveLength(1);
  });

  it('reads the history again after the download with the e-mails, which is a line of it', async () => {
    const user = await show({ canReadTickets: true });
    await pickCommand(user, 'Geçmiş');
    await waitFor(() => expect(calls('GET', '/history')).toHaveLength(1));
    answer(
      'GET',
      '/history',
      ok([{ id: 'h1', kind: 'emails_exported', at: '2026-12-01T09:00:00Z', data: { rows: 40 } }]),
    );
    await pickCommand(user, 'E-postalarla indir');
    expect(
      await screen.findByText('Sıralama e-postalarla indirildi (40 adres)'),
    ).toBeInTheDocument();
  });

  it('offers the formats of a competition scored by hand, each with a short example', async () => {
    const drawer = await openDrawer(await show());
    const radios = within(drawer).getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(within(drawer).getByText('Bir yarışmayı hep aynı biçimden aktar.')).toBeVisible();
    expect(within(drawer).getByText(/eposta;puan;derece/)).toBeVisible();
    await userEvent.click(within(drawer).getByRole('radio', { name: 'CTFd' }));
    expect(within(drawer).getByText(/place,user name,user email,score/)).toBeVisible();
  });

  it('asks for the mapping of a Codeforces file before anything is sent', async () => {
    competition.stages = [{ id: 'st1', position: 1, strategy: 'problems', config: {} }];
    answer('GET', '/stages/st1/items', ok([]));
    answer('POST', '/imports/preview', ok({ ...PREVIEW, format: 'codeforces_gym' }));
    const user = await show();
    const drawer = await openDrawer(user);
    expect(within(drawer).getByText(/eposta;soru;sonuc;zaman/)).toBeVisible();
    await user.click(within(drawer).getByRole('radio', { name: 'Codeforces' }));
    await user.upload(within(drawer).getByLabelText('Sonuç dosyası'), FILE);
    await within(drawer).findByText('Seçilen: sonuc.csv');
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Codeforces için eşleme listesi gerekir.',
    );
    expect(calls('POST', '/imports/preview')).toHaveLength(0);
    await user.upload(
      within(drawer).getByLabelText('Eşleme listesi (CSV)'),
      new File(['handle;eposta'], 'esleme.csv'),
    );
    await within(drawer).findByText('Seçilen: esleme.csv');
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    await within(drawer).findByRole('heading', { name: 'Önizleme' });
    const { form } = calls('POST', '/imports/preview')[0];
    expect(form!.get('format')).toBe('codeforces_gym');
    expect(form!.get('stageId')).toBe('st1');
    expect((form!.get('mapping') as File).name).toBe('esleme.csv');
  });

  it('shows what would be written, then sends the same file with its digest', async () => {
    answer('POST', '/imports/preview', ok(PREVIEW));
    answer('POST', '/imports', ok(IMPORT, 201));
    const user = await show();
    const drawer = await previewed(user);
    expect(within(drawer).getByText(/Henüz hiçbiri yazılmadı/)).toBeInTheDocument();
    expect(within(drawer).getByText('Grace Hopper')).toBeInTheDocument();
    expect(within(drawer).getByText('kaynakta 1.')).toBeInTheDocument();
    expect(calls('POST', '/imports')).toHaveLength(0);
    // Nothing is refused, so nothing is asked about it
    expect(within(drawer).queryByText(/yazılmayacak/)).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    const [tried] = calls('POST', '/imports/preview');
    const [written] = calls('POST', '/imports');
    expect(written.form!.get('basedOn')).toBe('d1');
    expect(written.form!.has('skipRefused')).toBe(false);
    expect((written.form!.get('file') as File).name).toBe('sonuc.csv');
    expect(written.form!.get('format')).toBe(tried.form!.get('format'));
    expect(written.key).toBe('key-1');
    expect(calls('GET', '/leaderboard').length).toBeGreaterThan(1);
  });

  it('leaves the refused ones out only by the button that says how many are left', async () => {
    answer(
      'POST',
      '/imports/preview',
      ok({
        ...PREVIEW,
        rows: 6,
        refused: REFUSED,
        skipped: [{ code: 'already_recorded', rows: 2 }],
      }),
    );
    answer('POST', '/imports', ok(IMPORT, 201));
    const user = await show();
    const drawer = await previewed(user);
    // The same masked name twice is two people: their lines tell them apart
    const list = within(drawer).getByRole('region', { name: /Yazılamayanlar/ });
    expect(within(list).getByText('Satır 4: a***@example.com')).toBeInTheDocument();
    expect(within(list).getByText('Satır 7: a***@example.com')).toBeInTheDocument();
    expect(within(list).getByText('Yarışmada böyle biri yok.')).toBeInTheDocument();
    expect(within(list).getByText(/Kendi sonucunu aktaramazsın/)).toBeInTheDocument();
    expect(within(drawer).getByText('Zaten kayıtlı: 2')).toBeInTheDocument();
    expect(within(drawer).getByText('2 sonuç yazılmayacak.')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Kalan 2 sonucu aktar' }));
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    expect(calls('POST', '/imports')[0].form!.get('skipRefused')).toBe('true');
  });

  it('keeps the key of an import whose answer was lost, and takes a new one for a new preview', async () => {
    answer('POST', '/imports/preview', ok(PREVIEW), ok({ ...PREVIEW, basedOn: 'd2' }));
    answer(
      'POST',
      '/imports',
      'lost',
      refuse(502, 'bad_gateway'),
      refuse(409, 'import_changed'),
      ok(IMPORT, 201),
    );
    const user = await show();
    const drawer = await previewed(user);
    const press = () => user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
    await press();
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Yanıt gelmedi; sonuçlar yazılmış olabilir. Yeniden denemek iki kez yazmaz.',
    );
    expect(within(drawer).getByText(/2 sonuç var\./)).toBeInTheDocument();
    expect(within(drawer).queryByText(/Henüz hiçbiri yazılmadı/)).not.toBeInTheDocument();
    await press();
    await waitFor(() => expect(calls('POST', '/imports')).toHaveLength(2));
    await waitFor(() =>
      expect(within(drawer).getByRole('button', { name: '2 sonucu aktar' })).toBeEnabled(),
    );
    expect(calls('POST', '/imports/preview')).toHaveLength(1);
    await press();
    // It changed: a new preview, and it says so
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Yarışma bu arada değişti');
    expect(within(drawer).getByText(/Henüz hiçbiri yazılmadı/)).toBeInTheDocument();
    expect(calls('POST', '/imports/preview')).toHaveLength(2);
    await press();
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    const writes = calls('POST', '/imports');
    expect(writes.map((one) => one.key)).toEqual(['key-1', 'key-1', 'key-1', 'key-2']);
    expect(writes.map((one) => one.form!.get('basedOn'))).toEqual(['d1', 'd1', 'd1', 'd2']);
  });

  it.each([
    [403, 'forbidden'],
    [429, 'rate_limited'],
  ])(
    'does not say again that nothing is written when the next try gets %i',
    async (status, code) => {
      answer('POST', '/imports/preview', ok(PREVIEW));
      answer('POST', '/imports', 'lost', refuse(status, code));
      const user = await show();
      const drawer = await previewed(user);
      const press = () =>
        user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
      await press();
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('Yanıt gelmedi');
      await press();
      await waitFor(() =>
        expect(within(drawer).getByRole('alert')).not.toHaveTextContent('Yanıt gelmedi'),
      );
      expect(within(drawer).queryByText(/Henüz hiçbiri yazılmadı/)).not.toBeInTheDocument();
    },
  );

  it('says that the import whose answer was lost was taken back since, and tries the file again', async () => {
    answer('POST', '/imports/preview', ok(PREVIEW), ok({ ...PREVIEW, basedOn: 'd2' }));
    answer(
      'POST',
      '/imports',
      'lost',
      ok({ ...IMPORT, live: 0, revertedAt: '2026-12-01T10:05:00Z' }),
      ok(IMPORT, 201),
    );
    const user = await show();
    const drawer = await previewed(user);
    const press = () => user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
    await press();
    await within(drawer).findByRole('alert');
    await press();
    await waitFor(() =>
      expect(within(drawer).getByRole('alert')).toHaveTextContent(
        'Bu aktarma yazılmış, sonra geri alınmış.',
      ),
    );
    expect(screen.queryByText('1.200 sonuç aktarıldı')).not.toBeInTheDocument();
    await press();
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    expect(calls('POST', '/imports').map((one) => one.key)).toEqual(['key-1', 'key-1', 'key-2']);
  });

  it('stops at a mapping that cannot be read, until it is replaced or left out', async () => {
    answer('POST', '/imports/preview', ok(PREVIEW));
    const user = await show();
    const drawer = await openDrawer(user);
    const mapping = within(drawer).getByLabelText('Eşleme listesi (CSV, isteğe bağlı)');
    await user.upload(mapping, new File(['x'], 'bozuk.csv'));
    await within(drawer).findByRole('alert');
    // Another file does not take the words away
    await user.upload(within(drawer).getByLabelText('Sonuç dosyası'), FILE);
    await within(drawer).findByText('Seçilen: sonuc.csv');
    expect(within(drawer).getByRole('alert')).toHaveTextContent(/^Dosya okunamadı\. CSV/);
    expect(mapping).toHaveAccessibleDescription(/Dosya okunamadı/);
    const tryIt = within(drawer).getByRole('button', { name: 'Önizle' });
    expect(tryIt).toHaveAttribute('aria-disabled', 'true');
    await user.click(tryIt);
    expect(calls('POST', '/imports/preview')).toHaveLength(0);
    await user.click(within(drawer).getByRole('button', { name: /^Eşleme listesi.*kaldır$/ }));
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();
    expect(mapping).toHaveFocus();
    await user.click(tryIt);
    await within(drawer).findByRole('heading', { name: 'Önizleme' });
    expect(calls('POST', '/imports/preview')[0].form!.has('mapping')).toBe(false);
  });

  it('takes the same file again once it is corrected under its name', async () => {
    answer(
      'POST',
      '/imports/preview',
      refuse(400, 'competition_invalid', { reason: 'import_result_columns_missing' }),
      ok(PREVIEW),
    );
    const user = await show();
    const drawer = await openDrawer(user);
    const field = within(drawer).getByLabelText<HTMLInputElement>('Sonuç dosyası');
    await user.upload(field, FILE);
    await user.click(await within(drawer).findByRole('button', { name: 'Önizle' }));
    await within(drawer).findByRole('alert');
    // The browser calls it a change only when the field is empty; the one held stays until then
    await user.click(field);
    expect(field.files).toHaveLength(0);
    expect(within(drawer).getByText('Seçilen: sonuc.csv')).toBeInTheDocument();
    await user.upload(field, FILE);
    await waitFor(() => expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument());
  });

  it('brings why on screen: of the file, and of its preview', async () => {
    const seen = jest.fn();
    Element.prototype.scrollIntoView = function (this: Element, how) {
      if (this.getAttribute('role') === 'alert') seen(this.textContent, how);
    };
    try {
      answer('POST', '/imports/preview', refuse(403, 'forbidden'));
      const user = await show();
      const drawer = await openDrawer(user);
      const field = within(drawer).getByLabelText('Sonuç dosyası');
      await user.upload(field, new File(['x'], 'bozuk.csv'));
      await within(drawer).findByRole('alert');
      expect(seen).toHaveBeenLastCalledWith(expect.stringMatching(/^Dosya okunamadı/), {
        block: 'nearest',
      });
      await user.upload(field, FILE);
      await within(drawer).findByText('Seçilen: sonuc.csv');
      await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
      const said = await within(drawer).findByRole('alert');
      expect(seen).toHaveBeenCalledTimes(2);
      expect(seen).toHaveBeenLastCalledWith(said.textContent, { block: 'nearest' });
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('goes back to the file when what changed cannot be shown', async () => {
    answer('POST', '/imports/preview', ok(PREVIEW), 'lost');
    answer('POST', '/imports', refuse(409, 'import_changed'));
    const user = await show();
    const drawer = await previewed(user);
    await user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
    expect(await within(drawer).findByRole('button', { name: 'Önizle' })).toBeEnabled();
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Dosyayı yeniden önizle.');
    expect(within(drawer).getByText('Seçilen: sonuc.csv')).toBeInTheDocument();
    // Under why, so both are in sight
    expect(within(drawer).getByRole('button', { name: 'Önizle' })).toHaveFocus();
  });

  it('writes once when the button is pressed twice', async () => {
    answer('POST', '/imports/preview', ok(PREVIEW));
    answer('POST', '/imports', ok(IMPORT, 201));
    const user = await show();
    const drawer = await previewed(user);
    const button = within(drawer).getByRole('button', { name: '2 sonucu aktar' });
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    expect(calls('POST', '/imports')).toHaveLength(1);
  });

  it('says that nothing is left to import as news, not as a failure', async () => {
    const none = {
      ...PREVIEW,
      written: 0,
      entrants: [],
      skipped: [{ code: 'already_recorded', rows: 2 }],
    };
    answer('POST', '/imports/preview', ok(PREVIEW), ok(none));
    answer('POST', '/imports', refuse(409, 'nothing_to_import'));
    const user = await show();
    const drawer = await previewed(user);
    await user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
    expect(await within(drawer).findByText('Yazılacak yeni sonuç yok.')).toHaveAttribute(
      'role',
      'status',
    );
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /aktar$/ })).not.toBeInTheDocument();
  });

  it('says each warning before anything is written, one this panel does not know too', async () => {
    answer(
      'POST',
      '/imports/preview',
      ok({
        ...PREVIEW,
        warnings: [{ code: 'rejected_without_subtasks', count: 3 }, { code: 'a_new_code' }],
      }),
    );
    const drawer = await previewed(await show());
    expect(within(drawer).getByText(/^3 reddedilen gönderim 0 puan alacak/)).toBeVisible();
    expect(within(drawer).getByText(/^Panelin tanımadığı bir uyarı/)).toBeVisible();
    expect(within(drawer).getByRole('button', { name: '2 sonucu aktar' })).toBeEnabled();
  });

  it('puts the warning of doubled submissions beside the button, which still works', async () => {
    answer(
      'POST',
      '/imports/preview',
      ok({ ...PREVIEW, warnings: [{ code: 'submissions_same_minute', count: 3 }] }),
    );
    answer('POST', '/imports', ok(IMPORT, 201));
    const user = await show();
    const drawer = await previewed(user);
    const button = within(drawer).getByRole('button', { name: '2 sonucu aktar' });
    const warning = within(drawer).getByText(/3 gönderim, aynı dakikada/);
    expect(button.parentElement!.parentElement).toContainElement(warning);
    expect(button).toHaveAccessibleDescription(/3 gönderim, aynı dakikada/);
    expect(button).toBeEnabled();
  });

  describe('the order of the source among equals', () => {
    const TIED = { ...PREVIEW, warnings: [{ code: 'external_rank_unused', count: 2 }] };
    const saved = () => ({
      ...competition,
      stages: [
        {
          id: 'st1',
          position: 1,
          strategy: 'manual',
          config: { tieChain: ['external_rank', 'shared'] },
          configVersion: 5,
        },
      ],
    });

    it('goes first in the rules with a reason, then the file is tried again', async () => {
      answer('POST', '/imports/preview', ok(TIED), ok({ ...PREVIEW, basedOn: 'd2' }));
      answer('PATCH', '/stages/st1', ok(saved()));
      answer('POST', '/imports', ok(IMPORT, 201));
      const user = await show();
      const drawer = await previewed(user);
      const ranked = (rank: number, entrantId: string, displayName: string) => ({
        rank,
        entrantId,
        displayName,
        score: 5,
        rawScore: 5,
        entryId: `x-${entrantId}`,
      });
      answer(
        'GET',
        '/leaderboard',
        ok({
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'manual',
          rows: [ranked(1, 'n2', 'Grace Hopper'), ranked(2, 'n1', 'Ada Lovelace')],
        }),
      );
      const boards = calls('GET', '/leaderboard').length;
      await user.click(
        within(drawer).getByRole('button', { name: 'Eşitlerde kaynağın sırasını kullan' }),
      );
      const question = await screen.findByRole('alertdialog');
      await user.click(within(question).getByRole('button', { name: 'Kaynağın sırasını kullan' }));
      expect(await within(question).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      await user.type(within(question).getByLabelText('Neden'), 'CTFd sırası');
      await user.click(within(question).getByRole('button', { name: 'Kaynağın sırasını kullan' }));
      await waitFor(() => expect(question).not.toBeInTheDocument());
      expect(calls('PATCH', '/stages/st1')[0].json).toEqual({
        config: { tieChain: ['external_rank', 'shared'] },
        configVersion: 4,
        reason: 'CTFd sırası',
      });
      expect(within(drawer).queryByText(/aynı dereceyi paylaşıyorlar/)).not.toBeInTheDocument();
      // The ranking on the page is by the new rule before anything is imported
      await waitFor(() => expect(calls('GET', '/leaderboard').length).toBeGreaterThan(boards));
      expect(await screen.findByLabelText('Grace Hopper: puan')).toBeInTheDocument();
      expect(calls('POST', '/imports')).toHaveLength(0);
      await user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
      const [written] = calls('POST', '/imports');
      expect([written.form!.get('basedOn'), written.key]).toEqual(['d2', 'key-2']);
    });

    it('asks for no reason before anybody saw a result, unless core does', async () => {
      competition.status = 'open';
      answer('POST', '/imports/preview', ok(TIED), ok({ ...PREVIEW, basedOn: 'd2' }));
      answer('PATCH', '/stages/st1', refuse(400, 'reason_required'), ok(saved()));
      const user = await show();
      const drawer = await previewed(user);
      const ask = () =>
        user.click(
          within(drawer).getByRole('button', { name: 'Eşitlerde kaynağın sırasını kullan' }),
        );
      await ask();
      const question = await screen.findByRole('alertdialog');
      await user.type(within(question).getByLabelText('Neden'), 'x');
      await user.click(within(question).getByRole('button', { name: 'Kaynağın sırasını kullan' }));
      await waitFor(() => expect(question).not.toBeInTheDocument());
      expect(calls('PATCH', '/stages/st1').map((one) => one.json)).toEqual([
        expect.not.objectContaining({ reason: expect.anything() }),
        expect.objectContaining({ reason: 'x' }),
      ]);
    });
  });

  it('draws the first rows of a file of ten thousand, and more when asked', async () => {
    const many = Array.from({ length: 10_000 }, (_, at) => ({ ...REFUSED[0], line: at + 2 }));
    answer('POST', '/imports/preview', ok({ ...PREVIEW, rows: 10_002, refused: many }));
    const user = await show();
    const drawer = await previewed(user);
    const list = within(drawer).getByRole('region', { name: /Yazılamayanlar/ });
    expect(within(list).getAllByRole('listitem')).toHaveLength(50);
    await user.click(within(list).getByRole('button', { name: /daha fazla, 9\.950 kaldı/ }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(100);
  });

  it('goes on from the first new row when no more are left to draw', async () => {
    const many = Array.from({ length: 120 }, (_, at) => ({ ...REFUSED[0], line: at + 2 }));
    answer('POST', '/imports/preview', ok({ ...PREVIEW, rows: 122, refused: many }));
    const user = await show();
    const drawer = await previewed(user);
    const list = within(drawer).getByRole('region', { name: /Yazılamayanlar/ });
    const more = within(list).getByRole('button', { name: /daha fazla/ });
    await user.click(more);
    expect(more).toHaveFocus();
    await user.click(more);
    expect(more).not.toBeInTheDocument();
    expect(within(list).getAllByRole('listitem')).toHaveLength(120);
    expect(within(list).getAllByRole('listitem')[100]).toHaveFocus();
  });

  it('says a file core cannot read on the form, which keeps the file', async () => {
    answer(
      'POST',
      '/imports/preview',
      refuse(400, 'competition_invalid', { reason: 'import_result_columns_missing' }),
      ok(PREVIEW),
    );
    const user = await show();
    const drawer = await openDrawer(user);
    await user.upload(within(drawer).getByLabelText('Sonuç dosyası'), FILE);
    await within(drawer).findByText('Seçilen: sonuc.csv');
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(/gereken sütunlar yok/);
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    await user.click(await within(drawer).findByRole('button', { name: 'Dosyaya dön' }));
    expect(within(drawer).getByText('Seçilen: sonuc.csv')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Sonuç dosyası')).toHaveFocus();
  });

  describe('what of the table is seen outside', () => {
    const at = '2026-12-01T09:30:00Z';
    const rows = [
      {
        rank: null,
        entrantId: 'n1',
        displayName: 'Ada Lovelace',
        score: null,
        rawScore: null,
        entryId: null,
      },
    ];
    /** The ranking as core tells it: what others see of it, and whether this one says more. */
    const outside = (state: string, aheadOfPublic: boolean) =>
      answer(
        'GET',
        '/leaderboard',
        ok({
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'manual',
          rows,
          public: { state, audience: 'everyone', asOf: state === 'live' ? null : at },
          aheadOfPublic,
        }),
      );
    const stage = (more = {}) => ({
      id: 'st1',
      position: 1,
      strategy: 'manual',
      config: { tieChain: ['shared'] },
      configVersion: 4,
      visibility: 'live',
      updatedAt: '2026-12-01T09:00:00.000001Z',
      ...more,
    });
    const bar = () => screen.getByRole('region', { name: 'Tablo dışarıda' });
    const AHEAD = 'Bu tabloyu başkalarına gösterme';

    beforeEach(() => {
      Object.assign(competition, { publicResults: true, latestResult: null, stages: [stage()] });
      outside('live', false);
      answer('GET', '', ok(competition));
      answer('POST', '/imports/preview', ok(PREVIEW));
    });
    /** Somebody closed it meanwhile: the competition and its ranking both say another thing. */
    const closed = () => {
      answer('GET', '', ok({ ...competition, status: 'closed' }));
      outside('ended', true);
    };

    it('is read again after an import', async () => {
      answer('POST', '/imports', ok(IMPORT, 201));
      const user = await show();
      expect(bar()).toHaveTextContent('CanlıHerkes görüyor.');
      expect(screen.queryByText(AHEAD)).not.toBeInTheDocument();
      const drawer = await previewed(user);
      closed();
      await user.click(within(drawer).getByRole('button', { name: '2 sonucu aktar' }));
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
      await waitFor(() => expect(bar()).toHaveTextContent('Kapandı'));
      expect(screen.getByText(AHEAD)).toBeInTheDocument();
    });

    it('is read again after an import is taken back', async () => {
      answer('GET', '/imports', ok([IMPORT]));
      answer('POST', '/imports/i1/revert', ok({ ...IMPORT, live: 0 }));
      const user = await show();
      await user.click(await screen.findByRole('button', { name: /^CTFd, .*geri al$/ }));
      const question = await screen.findByRole('alertdialog');
      await user.type(within(question).getByLabelText('Neden'), 'Yanlış dosya');
      closed();
      await user.click(within(question).getByRole('button', { name: 'Aktarmayı geri al' }));
      await waitFor(() => expect(question).not.toBeInTheDocument());
      await waitFor(() => expect(bar()).toHaveTextContent('Kapandı'));
      expect(screen.getByText(AHEAD)).toBeInTheDocument();
    });

    it('is read again after the tie rule, whose answer has what somebody else chose meanwhile', async () => {
      answer(
        'POST',
        '/imports/preview',
        ok({ ...PREVIEW, warnings: [{ code: 'external_rank_unused', count: 2 }] }),
        ok({ ...PREVIEW, basedOn: 'd2' }),
      );
      const user = await show();
      const drawer = await previewed(user);
      // The answer has the choice somebody else made just before
      const next = {
        ...competition,
        stages: [
          stage({
            config: { tieChain: ['external_rank', 'shared'] },
            configVersion: 5,
            visibility: 'frozen',
            freezeAt: at,
            updatedAt: '2026-12-01T09:40:00.000002Z',
          }),
        ],
      };
      answer('PATCH', '/stages/st1', ok(next));
      answer('GET', '', ok(next));
      outside('frozen', true);
      await user.click(
        within(drawer).getByRole('button', { name: 'Eşitlerde kaynağın sırasını kullan' }),
      );
      const question = await screen.findByRole('alertdialog');
      await user.type(within(question).getByLabelText('Neden'), 'CTFd sırası');
      await user.click(within(question).getByRole('button', { name: 'Kaynağın sırasını kullan' }));
      await waitFor(() => expect(question).not.toBeInTheDocument());
      // The drawer is still open over it
      expect(await screen.findByText('Donmuş')).toBeInTheDocument();
      expect(screen.getByText(AHEAD)).toBeInTheDocument();
      expect(screen.queryByText('Canlı')).not.toBeInTheDocument();
    });
  });

  describe('the past imports', () => {
    const REVERTED = {
      ...IMPORT,
      id: 'i0',
      format: 'csv',
      written: 3,
      live: 0,
      revertedAt: '2026-12-01T09:00:00Z',
      revertReason: 'Yanlış dosya',
    };
    const event = (kind: string, importId: string, actorName: string) => ({
      id: `${kind}-${importId}`,
      kind,
      at: '2026-12-01T09:00:00Z',
      actorName,
      data: {
        importId,
        stageId: 'st1',
        rows: 1200,
        ...(kind === 'import_reverted' ? { reason: 'Yanlış dosya' } : {}),
      },
    });
    beforeEach(() => {
      answer('GET', '/imports', ok([IMPORT, REVERTED]));
      answer(
        'GET',
        '/history',
        ok([
          event('results_imported', 'i1', 'Yasemin Kurul'),
          event('import_reverted', 'i0', 'Deniz Görevli'),
          event('results_imported', 'i0', 'Ege Lider'),
          {
            id: 'h4',
            kind: 'emails_exported',
            at: '2026-12-01T09:00:00Z',
            actorName: 'Yasemin Kurul',
            data: { rows: 40 },
          },
          // core leaves a zero out
          { ...event('import_reverted', 'i9', 'Ege Lider'), data: { importId: 'i9' } },
        ]),
      );
    });

    it('say the format, who, how many count, and why one was taken back', async () => {
      await show();
      const card = (await screen.findByText('İçe aktarılan sonuçlar')).closest<HTMLElement>(
        '[data-slot=card]',
      )!;
      await within(card).findByText(/Yasemin Kurul/);
      const [first, second] = within(card).getAllByRole('listitem');
      expect(first).toHaveTextContent('CTFd');
      expect(first).toHaveTextContent('1.200 satır yazıldı, bugün geçerli 1.150');
      expect(second).toHaveTextContent('Ege Lider');
      expect(second).toHaveTextContent('Geri alındı: Deniz Görevli');
      expect(second).toHaveTextContent('Neden: Yanlış dosya');
      expect(within(second).queryByRole('button')).not.toBeInTheDocument();
    });

    it('are taken back with a reason', async () => {
      answer('POST', '/imports/i1/revert', refuse(403, 'own_entrant'), ok({ ...IMPORT, live: 0 }));
      const user = await show();
      await user.click(await screen.findByRole('button', { name: /^CTFd, .*geri al$/ }));
      const question = await screen.findByRole('alertdialog');
      const revert = () =>
        user.click(within(question).getByRole('button', { name: 'Aktarmayı geri al' }));
      await revert();
      expect(await within(question).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      expect(calls('POST', '/imports/i1/revert')).toHaveLength(0);
      await user.type(within(question).getByLabelText('Neden'), 'Yanlış dosya');
      await revert();
      await waitFor(() =>
        expect(within(question).getByRole('alert')).toHaveTextContent(
          /başka bir yetkili geri almalı/,
        ),
      );
      const reads = calls('GET', '/imports').length;
      await revert();
      await waitFor(() => expect(question).not.toBeInTheDocument());
      expect(calls('POST', '/imports/i1/revert')[1].json).toEqual({ reason: 'Yanlış dosya' });
      expect(calls('GET', '/imports').length).toBeGreaterThan(reads);
    });

    it('are in the history in Turkish, and the ledger marks their rows', async () => {
      const entries = Array.from({ length: 101 }, (_, at) => ({
        id: `x${at}`,
        entrantId: 'n1',
        points: at,
        recordedAt: '2026-12-01T10:00:00Z',
        ...(at === 100 ? { importId: 'i1', source: 'import:i1', externalRank: 3 } : {}),
      }));
      answer('GET', '/entries', ok(entries));
      const user = await show();
      await pickCommand(user, 'Geçmiş');
      expect(await screen.findAllByText('Dış sonuç içe aktarıldı (1.200 satır)')).toHaveLength(2);
      expect(screen.getByText('İçe aktarma geri alındı (1.200 satır)')).toBeInTheDocument();
      expect(screen.getByText('Sıralama e-postalarla indirildi (40 adres)')).toBeInTheDocument();
      expect(screen.getByText('İçe aktarma geri alındı (0 satır)')).toBeInTheDocument();
      expect(await screen.findByText('İçe aktarıldı, kaynakta 3. sırada')).toBeInTheDocument();
      expect(screen.queryByText('Ada Lovelace: 0')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Puan geçmişi: daha fazla/ }));
      expect(screen.getByText('Ada Lovelace: 0')).toBeInTheDocument();
    });
  });
});
