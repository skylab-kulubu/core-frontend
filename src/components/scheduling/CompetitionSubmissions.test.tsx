import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { pickCommand } from '@/test/competition-menu';
import { coreCallUrl } from '@/test/core-call';
import { fileOf, settingsOf, submissionCore, versionOf } from '@/test/submission-core';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));

const ADA = { id: 'n1', displayName: 'Ada Örnek' };
const EFE = { id: 'n2', displayName: 'Efe Deneme' };
const SU = { id: 'n3', displayName: 'Su Misal' };
const CAN = { id: 'n4', displayName: 'Can Temsil' };

describe('what the entrants hand in', () => {
  // jsdom has no PointerEvent; base-ui sends one on a click
  beforeAll(() => {
    if (!('PointerEvent' in window))
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  });
  const realFetch = global.fetch;
  let core: ReturnType<typeof submissionCore>;
  let sent: Array<{ name: string; body: unknown }>;
  /**
   * What happens to the next request of this name before core gets it, or that it is not sent, or
   * that its answer is lost.
   */
  let instead: Record<string, 'unsent' | 'unanswered' | (() => void)>;

  const bodies = (name: string) => sent.filter((one) => one.name === name).map(({ body }) => body);

  beforeEach(() => {
    window.history.replaceState(null, '', '/events/e1/competition');
    sent = [];
    instead = {};
    global.fetch = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = coreCallUrl(input);
      const method = init.method ?? 'GET';
      const name = `${method} ${url.pathname.replace('/v1/competitions/c1/', '')}`;
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      sent.push({ name, body });
      const turn = instead[name];
      delete instead[name];
      if (turn === 'unsent') throw new TypeError('Failed to fetch');
      if (typeof turn === 'function') turn();
      const { status, json } = core.answer(method, url, body);
      if (turn === 'unanswered') throw new TypeError('Failed to fetch');
      return {
        ok: status < 300,
        status,
        headers: new Headers(),
        text: async () => (status === 204 ? '' : JSON.stringify(json)),
      } as Response;
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  async function show(options: Partial<Parameters<typeof submissionCore>[0]> = {}) {
    core = submissionCore({ people: [ADA, EFE, SU, CAN], ...options });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByRole('button', { name: 'Diğer eylemler' });
    await waitFor(() => expect(bodies('GET stages/st1/submission-settings')).toHaveLength(1));
    return user;
  }
  const rows = async () =>
    (
      await screen.findAllByRole('button', {
        name: /: (bekliyor|kabul|redded|gizlen|teslim yok|yarış)/,
      })
    )
      .map((one) => one.getAttribute('aria-label') ?? one.textContent)
      .filter(Boolean);
  const open = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
    await user.click(await screen.findByRole('button', { name }));
    const drawer = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(drawer).queryByRole('textbox', { name: 'Neden' }) ?? drawer).toBeEnabled(),
    );
    return within(drawer);
  };

  const sendFor = async (
    user: ReturnType<typeof userEvent.setup>,
    drawer: Awaited<ReturnType<typeof open>>,
  ) => {
    const button = await drawer.findByRole('button', { name: 'Adına teslim et…' });
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'));
    await user.click(button);
  };

  it('shows nothing, and no error, where core takes no submissions', async () => {
    const user = await show({ off: true });
    await screen.findByRole('heading', { name: 'Sıralama' });
    expect(screen.queryByText('Teslimler')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    await screen.findByRole('menuitem', { name: 'Yenile' });
    expect(screen.queryByRole('menuitem', { name: 'Teslim al…' })).not.toBeInTheDocument();
    expect(bodies('GET stages/st1/submissions')).toHaveLength(0);
  });

  it('starts taking submissions from the menu, until the end of the Stage unless told', async () => {
    const user = await show({ settings: null });
    expect(screen.queryByRole('heading', { name: 'Teslimler' })).not.toBeInTheDocument();
    await pickCommand(user, 'Teslim al…');
    const drawer = within(await screen.findByRole('dialog', { name: 'Teslim ayarı' }));
    await user.click(drawer.getByRole('checkbox', { name: 'Dosya' }));
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('heading', { name: 'Teslimler' })).toBeInTheDocument();
    expect(bodies('PUT stages/st1/submission-settings')).toEqual([
      {
        opensAt: null,
        closesAt: '2099-12-25T20:59:00.000Z',
        acceptsLinks: true,
        acceptsFiles: false,
        maxFiles: 1,
        maxFileMib: 1,
        fileTypes: [],
        basedOn: null,
      },
    ]);
    expect(await rows()).toHaveLength(4);
  });

  it('lists who waits for a decision first, and who sent nothing', async () => {
    const user = await show({
      versions: [
        versionOf('n1', 2, { late: true, submittedAs: 'organizer' }),
        versionOf('n2', 1, { status: 'accepted' }),
        versionOf('n3', 1),
      ],
    });
    expect(await rows()).toEqual(['Ada Örnek: bekliyor', 'Su Misal: bekliyor']);
    expect(
      screen.getByText(/2\. sürüm · .* · geç · düzenleyici gönderdi · 1 bağlantı/),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Teslim yok/ }));
    expect(await rows()).toEqual(['Can Temsil: teslim yok']);
    await user.click(screen.getByRole('button', { name: /^Tümü/ }));
    expect(await rows()).toEqual([
      'Ada Örnek: bekliyor',
      'Su Misal: bekliyor',
      'Efe Deneme: kabul edildi',
      'Can Temsil: teslim yok',
    ]);
  });

  it('goes on to the next one that waits, and asks why something is refused', async () => {
    const user = await show({ versions: [versionOf('n1', 2), versionOf('n3', 1)] });
    let drawer = await open(user, /^Ada Örnek: bekliyor/);
    await user.click(drawer.getByRole('button', { name: 'Reddet' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Neden gerekli.');
    expect(drawer.getByRole('textbox', { name: 'Neden' })).toHaveFocus();
    expect(bodies('POST stages/st1/submissions/n1-v2/status')).toHaveLength(0);
    await user.type(drawer.getByRole('textbox', { name: 'Neden' }), 'Bağlantı açılmıyor');
    await user.click(drawer.getByRole('button', { name: 'Reddet' }));
    // The next one is on screen, and the keyboard is on it
    const next = await screen.findByRole('region', { name: 'Su Misal, 1. sürüm' });
    expect(next).toHaveFocus();
    expect(bodies('POST stages/st1/submissions/n1-v2/status')).toEqual([
      { status: 'rejected', reason: 'Bağlantı açılmıyor', basedOnStatus: 'pending' },
    ]);
    drawer = within(screen.getByRole('dialog', { name: 'Su Misal' }));
    await waitFor(() => expect(drawer.getByRole('textbox', { name: 'Neden' })).toBeEnabled());
    expect(drawer.getByRole('textbox', { name: 'Neden' })).toHaveValue('');
    await user.click(drawer.getByRole('button', { name: 'Kabul et' }));
    // None left: it stays, to see or to take back
    await user.click(await drawer.findByRole('button', { name: 'Kararı geri al' }));
    await waitFor(() => expect(core.versions('n3')[0].status).toBe('pending'));
  });

  it('asks before a typed reason is dropped for another entrant', async () => {
    const user = await show({ versions: [versionOf('n1', 2), versionOf('n3', 1)] });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await user.type(drawer.getByRole('textbox', { name: 'Neden' }), 'Eksik');
    await user.click(drawer.getByRole('button', { name: 'Sonraki' }));
    await user.click(await screen.findByRole('button', { name: 'Değişiklikleri sil' }));
    expect(await screen.findByRole('dialog', { name: 'Su Misal' })).toBeInTheDocument();
  });

  it('decides on no version that came meanwhile without its being seen', async () => {
    const user = await show({ versions: [versionOf('n1', 1)] });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    instead['POST stages/st1/submissions/n1-v1/status'] = () => core.sends(versionOf('n1', 2));
    await user.click(drawer.getByRole('button', { name: 'Kabul et' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Bu teslim bu arada değişti.');
    expect(await drawer.findByText('2. sürüm geldi')).toBeVisible();
    expect(drawer.getByRole('button', { name: 'Kabul et' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(drawer.getByRole('button', { name: 'Son sürüme bak' }));
    await user.click(drawer.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(core.versions('n1')[0].status).toBe('accepted'));
  });

  it('opens a file once its scan is over, and never one the scan refused', async () => {
    const user = await show({
      versions: [
        versionOf('n1', 1, {
          files: [fileOf('m1', 'oyun.zip', 'clean'), fileOf('m2', 'virus.zip', 'rejected')],
        }),
      ],
    });
    const tab = { closed: false, opener: {}, location: { href: '' }, close: jest.fn() };
    const opened = jest.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    expect(drawer.queryByRole('button', { name: 'virus.zip: aç' })).not.toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'oyun.zip: aç' }));
    await waitFor(() => expect(tab.location.href).toBe('https://files.example.org/m1'));
    opened.mockRestore();
  });

  it('reads the versions again while a file is being scanned', async () => {
    const user = await show({
      versions: [versionOf('n1', 1, { files: [fileOf('m1', 'oyun.zip', 'pending')] })],
    });
    const polls: Array<() => void> = [];
    const interval = jest.spyOn(window, 'setInterval').mockImplementation(((
      run: () => void,
      wait: number,
    ) => {
      if (wait === 10_000) polls.push(run);
      return 0;
    }) as unknown as typeof window.setInterval);
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    expect(await drawer.findByText(/taranıyor/)).toBeVisible();
    core.scanned('m1', 'clean');
    await act(async () => polls.at(-1)?.());
    expect(await drawer.findByRole('button', { name: 'oyun.zip: aç' })).toBeVisible();
    interval.mockRestore();
  });

  it('sends for an entrant who sent nothing', async () => {
    const user = await show({
      settings: settingsOf({ closesAt: '2026-12-20T20:59:00Z', acceptsFiles: false }),
    });
    const drawer = await open(user, /^Can Temsil: teslim yok/);
    await sendFor(user, drawer);
    expect(drawer.getByRole('form', { name: 'Can Temsil: adına teslim' })).toHaveFocus();
    expect(drawer.getByText(/Son teslim geçti; geç diye işaretlenir\./)).toBeVisible();
    const link = drawer.getByRole('textbox', { name: 'Bağlantı 1' });
    await user.type(link, 'http://oyun.example.org');
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('https:// ile başlamalı');
    await user.clear(link);
    await user.type(link, 'https://oyun.example.org');
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await screen.findByRole('region', { name: 'Can Temsil, 1. sürüm' })).toBeVisible();
    expect(bodies('POST stages/st1/submissions')).toEqual([
      { entrantId: 'n4', links: ['https://oyun.example.org'], files: [], basedOnVersion: 0 },
    ]);
  });

  it('sends for them from what they sent since the list was read, not from before it', async () => {
    const user = await show({ versions: [versionOf('n1', 1)] });
    await rows();
    core.sends(versionOf('n1', 2));
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await sendFor(user, drawer);
    expect(drawer.getByText(/^3\. sürüm olur;/)).toBeVisible();
    expect(drawer.getByRole('textbox', { name: 'Bağlantı 1' })).toHaveValue(
      'https://example.org/n1/2',
    );
    // The list is read again too
    expect(await screen.findByText(/^2\. sürüm · /)).toBeInTheDocument();
  });

  it('shows what was sent since the list said there was nothing', async () => {
    const user = await show();
    await rows();
    core.sends(versionOf('n4', 1));
    const drawer = await open(user, /^Can Temsil: teslim yok/);
    expect(await drawer.findByText(/^1\. sürüm · /)).toBeVisible();
    expect(drawer.queryByText('Teslim yok.')).not.toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(core.versions('n4')[0].status).toBe('accepted'));
  });

  it.each([
    ['before it is sent', 'GET stages/st1/submissions', 0],
    ['while it is sent', 'POST stages/st1/submissions', 1],
  ])('writes over no version that came %s', async (_, request, posts) => {
    const user = await show({ versions: [versionOf('n1', 2)] });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await sendFor(user, drawer);
    await user.type(drawer.getByRole('textbox', { name: 'Bağlantı 1' }), '/yeni');
    instead[request] = () => core.sends(versionOf('n1', 3));
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await drawer.findByText('3. sürüm geldi')).toBeVisible();
    expect(drawer.getByRole('button', { name: 'Adına teslim et' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(bodies('POST stages/st1/submissions')).toHaveLength(posts);
    expect(core.versions('n1')).toHaveLength(2);
    await user.click(drawer.getByRole('button', { name: 'Son sürüme bak' }));
    await user.click(await screen.findByRole('button', { name: 'Değişiklikleri sil' }));
    expect(await screen.findByRole('region', { name: 'Ada Örnek, 3. sürüm' })).toBeVisible();
  });

  it('sends once what core has already, its answer lost', async () => {
    const user = await show({ versions: [versionOf('n1', 1)] });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await sendFor(user, drawer);
    instead['POST stages/st1/submissions'] = 'unanswered';
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Yanıt gelmedi. Yeniden dene');
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await screen.findByRole('region', { name: 'Ada Örnek, 2. sürüm' })).toBeVisible();
    expect(core.versions('n1')).toHaveLength(2);
  });

  it('decides over no decision that was made meanwhile without its being seen', async () => {
    const user = await show({ versions: [versionOf('n1', 1)] });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    core.decide('n1-v1', { status: 'rejected', reason: 'Dosya eksik' });
    await user.click(drawer.getByRole('button', { name: 'Kabul et' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Bu teslim bu arada değişti.');
    expect(await drawer.findByText('Neden: Dosya eksik')).toBeVisible();
    expect(core.versions('n1')[0].status).toBe('rejected');
    await user.click(drawer.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(core.versions('n1')[0].status).toBe('accepted'));
  });

  it('asks before what is typed is dropped for the form, and in it', async () => {
    const user = await show({ versions: [versionOf('n1', 1)] });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await user.type(drawer.getByRole('textbox', { name: 'Neden' }), 'Eksik');
    await sendFor(user, drawer);
    await user.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(drawer.getByRole('textbox', { name: 'Neden' })).toHaveValue('Eksik');
    await sendFor(user, drawer);
    await user.click(await screen.findByRole('button', { name: 'Değişiklikleri sil' }));
    const form = await screen.findByRole('form', { name: 'Ada Örnek: adına teslim' });
    await waitFor(() => expect(form).toContainElement(document.activeElement as HTMLElement));
    const link = drawer.getByRole('textbox', { name: 'Bağlantı 1' });
    await user.type(link, '/yeni');
    await user.click(drawer.getByRole('button', { name: 'Vazgeç' }));
    const question = within(await screen.findByRole('alertdialog'));
    expect(link).toHaveValue('https://example.org/n1/1/yeni');
    await user.click(question.getByRole('button', { name: 'Değişiklikleri sil' }));
    const back = await screen.findByRole('region', { name: 'Ada Örnek, 1. sürüm' });
    await waitFor(() => expect(back).toContainElement(document.activeElement as HTMLElement));
  });

  it('says of a file that is being scanned that it is, in the form too', async () => {
    const user = await show({
      versions: [
        versionOf('n1', 1, {
          files: [fileOf('m1', 'oyun.zip', 'clean'), fileOf('m2', 'ekran.zip', 'pending')],
        }),
      ],
    });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await sendFor(user, drawer);
    const picker = document.querySelector<HTMLInputElement>('input[type=file]')!;
    await userEvent
      .setup({ applyAccept: false })
      .upload(picker, [new File(['x'], 'sunum.pdf', { type: 'application/pdf' })]);
    const file = (name: string) =>
      drawer.getByText(name).closest<HTMLElement>('[data-slot=file-row]');
    await waitFor(() => expect(file('sunum.pdf')).toHaveTextContent('Taranıyor'));
    expect(file('ekran.zip')).toHaveTextContent('Taranıyor');
    expect(file('oyun.zip')).toHaveTextContent('Yüklendi');
  });

  it('offers no hiding, and still says it of one core has hidden', async () => {
    const user = await show({ versions: [versionOf('n1', 1, { status: 'hidden' })] });
    expect(await screen.findByRole('button', { name: /^Gizlenen/ })).toBeVisible();
    const drawer = await open(user, /^Ada Örnek: gizlendi/);
    expect(drawer.getByText('Gizlendi')).toBeVisible();
    expect(drawer.getByRole('button', { name: 'Reddet' })).toBeVisible();
    expect(drawer.queryByRole('button', { name: 'Gizle' })).not.toBeInTheDocument();
  });

  it('starts another version from the files of the last, and checks a new one first', async () => {
    const user = await show({
      versions: [
        versionOf('n1', 1, {
          links: [],
          files: [fileOf('m1', 'oyun.zip', 'clean'), fileOf('m2', 'virus.zip', 'rejected')],
        }),
      ],
    });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await sendFor(user, drawer);
    expect(drawer.getByText('oyun.zip')).toBeVisible();
    expect(drawer.queryByText('virus.zip')).not.toBeInTheDocument();
    const picker = document.querySelector<HTMLInputElement>('input[type=file]')!;
    await userEvent
      .setup({ applyAccept: false })
      .upload(picker, [new File(['x'], 'sunum.pdf'), new File(['x'], 'not.txt')]);
    expect(await drawer.findByText('Bu tür alınmıyor. Alınanlar: PDF, ZIP.')).toBeVisible();
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await drawer.findByText(/Yüklenemeyen dosyayı kaldır/)).toBeVisible();
    await user.click(drawer.getByRole('button', { name: /not\.txt/ }));
    await user.click(drawer.getByRole('button', { name: 'Adına teslim et' }));
    expect(await screen.findByRole('region', { name: 'Ada Örnek, 2. sürüm' })).toBeVisible();
    // The one the Stage takes, and not the other
    expect(bodies('POST /v1/media')).toHaveLength(1);
    expect(bodies('POST stages/st1/submissions')).toEqual([
      {
        entrantId: 'n1',
        links: [],
        files: ['m1', expect.stringMatching(/^m/)],
        basedOnVersion: 1,
      },
    ]);
  });

  it('says where else a file stays before one version is emptied for good', async () => {
    const files = [fileOf('m1', 'oyun.zip', 'clean')];
    const user = await show({
      versions: [
        versionOf('n1', 1, { files }),
        versionOf('n1', 2, { files }),
        versionOf('n1', 3, { files, links: ['https://example.org/n1/1'] }),
      ],
    });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    await user.click(await drawer.findByRole('button', { name: 'İçeriği kaldır: 3. sürüm' }));
    const question = within(await screen.findByRole('alertdialog'));
    expect(question.getByText('oyun.zip: 1. ve 2. sürümde de var.')).toBeVisible();
    expect(question.getByText('example.org/n1/1: 1. sürümde de var.')).toBeVisible();
    await user.click(question.getByRole('button', { name: 'İçeriği kaldır' }));
    expect(await drawer.findByText('İçeriği kaldırıldı.')).toBeVisible();
    expect(core.versions('n1').map((one) => one.contentRemoved)).toEqual([true, false, false]);
    // Nothing is left to decide on
    expect(drawer.queryByRole('button', { name: 'Kabul et' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^İçeriği kaldırılan/, hidden: true })).toBeVisible();
  });

  it('lets who may not archive decide, and remove nothing', async () => {
    const user = await show({
      competition: { can: { publish: true, archive: false } },
      versions: [versionOf('n1', 1)],
    });
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    expect(drawer.getByRole('button', { name: 'Kabul et' })).toBeEnabled();
    expect(drawer.queryByRole('button', { name: /^İçeriği kaldır:/ })).not.toBeInTheDocument();
  });

  it('takes an emptied one that is out back, so that they can send again', async () => {
    const user = await show({
      versions: [versionOf('n1', 1, { status: 'disqualified', contentRemoved: true, links: [] })],
    });
    await user.click(await screen.findByRole('button', { name: /^Yarışma dışı/ }));
    const drawer = await open(user, /^Ada Örnek: yarışma dışı/);
    expect(drawer.queryByRole('button', { name: 'Adına teslim et…' })).not.toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Reddet' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(drawer.getByRole('button', { name: 'Kararı geri al' })).toBeEnabled(),
    );
    await user.click(drawer.getByRole('button', { name: 'Kararı geri al' }));
    expect(await drawer.findByRole('button', { name: 'Adına teslim et…' })).toBeVisible();
  });

  it('tells an organizer who competes why there is nothing to do here', async () => {
    await show({ competes: true, versions: [versionOf('n1', 1)] });
    expect(await screen.findByText(/Bu yarışmada yarışıyorsun/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Teslim ayarı' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers an organizer who competes nothing to set up either', async () => {
    const user = await show({ competes: true, settings: null });
    await waitFor(() => expect(bodies('GET stages/st1/submissions')).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    await screen.findByRole('menuitem', { name: 'Yenile' });
    expect(screen.queryByRole('menuitem', { name: 'Teslim al…' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('only reads what a cancelled competition was handed', async () => {
    const user = await show({
      competition: { status: 'cancelled' },
      versions: [versionOf('n1', 1)],
    });
    expect(await screen.findByText(/Yarışma iptal edildi; teslim alınmıyor\./)).toBeVisible();
    const drawer = await open(user, /^Ada Örnek: bekliyor/);
    expect(await drawer.findByRole('button', { name: 'İçeriği kaldır: 1. sürüm' })).toBeVisible();
    expect(drawer.queryByRole('button', { name: 'Kabul et' })).not.toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Adına teslim et…' })).not.toBeInTheDocument();
  });

  it('keeps what was typed when somebody else saved the settings, and says theirs', async () => {
    const user = await show();
    await user.click(await screen.findByRole('button', { name: 'Teslim ayarı' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Teslim ayarı' }));
    const most = drawer.getByRole('textbox', { name: 'En çok dosya' });
    await user.clear(most);
    await user.type(most, '5');
    core.saves({ maxFiles: 2, maxFileMib: 10 });
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Teslim ayarı bu arada değişti.');
    expect(drawer.getByText('Şimdi kayıtlı: 2')).toBeVisible();
    expect(most).toHaveValue('5');
    expect(drawer.getByRole('textbox', { name: 'Dosya başına MB' })).toHaveValue('10');
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(core.settings()).toMatchObject({ maxFiles: 5, maxFileMib: 10 }));
  });

  it('says that a later close opens the submissions again', async () => {
    const user = await show({ settings: settingsOf({ closesAt: '2026-12-20T20:59:00Z' }) });
    expect(await screen.findByText(/^Teslim 20 Ara.* kapandı\./)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Teslim ayarı' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Teslim ayarı' }));
    expect(drawer.getByText(/Bu zaman geçti/)).toBeVisible();
    const close = drawer.getByRole('textbox', { name: 'Son teslim' });
    await user.clear(close);
    await user.type(close, '25.12.2099 23:59');
    expect(drawer.getByText(/Teslim yeniden açılır/)).toBeVisible();
  });

  it('finds one of many by name, a team by its people too', async () => {
    const people = Array.from({ length: 30 }, (_, at) => ({
      id: `t${at}`,
      displayName: `Takım ${at}`,
      members: [`Üye ${at}`, `Üye ${at}b`],
    }));
    const user = await show({ people, competition: { entrantMode: 'team' } });
    expect(await rows()).toHaveLength(10);
    await user.click(screen.getByRole('button', { name: /^Teslimler: daha fazla/ }));
    expect(await rows()).toHaveLength(30);
    await user.type(screen.getByRole('searchbox', { name: 'Teslimlerde ara' }), 'üye 17b');
    expect(await rows()).toEqual(['Takım 17: teslim yok']);
  });

  it('keeps who left the competition, with what they sent', async () => {
    await show({
      people: [ADA, { ...EFE, status: 'withdrawn' }],
      versions: [versionOf('n2', 1)],
    });
    expect(await rows()).toEqual(['Efe Deneme: bekliyor']);
    expect(await screen.findByText(/yarışmadan çekildi$/)).toBeVisible();
  });

  it('opens those of a Stage that was taken out from the history, to read and to empty', async () => {
    const user = await show({
      versions: [versionOf('n1', 1, { files: [fileOf('m1', 'oyun.zip', 'clean')] })],
    });
    core.wrote('stage_archived', { stageId: 'st1', stage: 'Eleme' });
    await screen.findByRole('heading', { name: 'Teslimler' });
    await pickCommand(user, 'Geçmiş');
    await user.click(await screen.findByRole('button', { name: 'Eleme: teslimler' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Eleme: teslimler' }));
    expect(await drawer.findByText(/^1\. sürüm .* · 1 dosya, 1 bağlantı$/)).toBeVisible();
    await user.click(drawer.getByRole('button', { name: /^Ada Örnek/ }));
    expect(await drawer.findByRole('button', { name: 'İçeriği kaldır: 1. sürüm' })).toBeVisible();
    expect(drawer.getByText('oyun.zip')).toBeVisible();
    expect(drawer.queryByRole('button', { name: 'oyun.zip: aç' })).not.toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Kabul et' })).not.toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Bütün teslimler' }));
    expect(await drawer.findByRole('button', { name: /^Ada Örnek/ })).toBeVisible();
  });

  it('says that the submissions could not be read, and reads them again', async () => {
    instead['GET stages/st1/submissions'] = 'unsent';
    const user = await show({ versions: [versionOf('n1', 1)] });
    expect(await screen.findByText(/Sunucuya ulaşılamadı|Teslimler yüklenemedi/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await rows()).toEqual(['Ada Örnek: bekliyor']);
  });
});
