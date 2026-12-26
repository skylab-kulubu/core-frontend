import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import {
  EventCertificatesPanel,
  failedBatches,
} from '@/components/certificates/EventCertificatesPanel';
import { certificatesApi, type CertificateBatch } from '@/lib/api/certificates';
import { ProblemError } from '@/lib/api/core';
import { openPdf } from '@/lib/open-pdf';

const mockPush = jest.fn();
jest.mock('@/lib/open-pdf', () => ({
  ...jest.requireActual('@/lib/open-pdf'),
  openPdf: jest.fn(),
}));

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));

jest.mock('@/lib/api/certificates', () => ({
  certificatesApi: {
    summary: jest.fn(),
    templates: jest.fn(),
    listIssued: jest.fn(),
    listBatches: jest.fn(),
    retryBatch: jest.fn(),
    finalize: jest.fn(),
    revoke: jest.fn(),
    reissue: jest.fn(),
    issue: jest.fn(),
    // An older core: no rule editor
    rule: jest.fn(() => {
      const { ProblemError: Problem } = jest.requireActual('@/lib/api/core');
      return Promise.reject(new Problem(404, 'Not Found'));
    }),
    setRule: jest.fn(),
    // An older core: no attendance list
    attendance: jest.fn(() => {
      const { ProblemError: Problem } = jest.requireActual('@/lib/api/core');
      return Promise.reject(new Problem(404, 'Not Found'));
    }),
    rescan: jest.fn(),
    resendMail: jest.fn(),
    resendEventMails: jest.fn(),
    // An older core: no Event templates; the card names the resolved one from the figures
    eventTemplate: jest.fn(() => {
      const { ProblemError: Problem } = jest.requireActual('@/lib/api/core');
      return Promise.reject(new Problem(404, 'Not Found'));
    }),
    resolve: jest.fn(() => Promise.reject(new Error('404'))),
    createEventTemplate: jest.fn(),
    previewEvent: jest.fn(),
    setBinding: jest.fn(),
    clearBinding: jest.fn(),
  },
}));

const api = certificatesApi as unknown as Record<string, jest.Mock>;

function batch(id: string, failedCount: number, createdAt: string): CertificateBatch {
  return {
    id,
    eventId: 'e1',
    templateVersionId: 'v1',
    templateSource: 'clubDefault',
    reason: 'finalization',
    status: failedCount ? 'partial' : 'completed',
    totalCount: 10,
    queuedCount: 0,
    issuedCount: 10 - failedCount,
    failedCount,
    createdAt,
  };
}

function summary(failedCount: number) {
  return {
    eventId: 'e1',
    attendanceFinalizedAt: '2026-10-10T10:00:00Z',
    eligibleCount: 10,
    issuedCount: 10 - failedCount,
    queuedCount: 0,
    failedCount,
    revokedCount: 0,
    resolution: {
      source: 'clubDefault',
      template: { id: 't1', name: 'SKY LAB' },
      version: { version: 1 },
    },
  };
}

function renderPanel(canIssue = true) {
  render(
    <EventCertificatesPanel
      eventId="e1"
      eventName="GeceKodu"
      ownerTeam="GECEKODU"
      attendanceRule="once"
      finalizeOpen
      tickets={[]}
      canIssue={canIssue}
      canBind={false}
      canRevoke={false}
      canReadIssued={false}
    />,
  );
}

describe('EventCertificatesPanel finalization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.summary.mockResolvedValue({ ...summary(0), attendanceFinalizedAt: undefined });
    api.templates.mockResolvedValue([]);
    api.listIssued.mockResolvedValue([]);
    api.listBatches.mockResolvedValue([]);
  });

  function renderFinalize(finalizeOpen: boolean) {
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="once"
        finalizeOpen={finalizeOpen}
        tickets={[]}
        canIssue
        canBind={false}
        canRevoke={false}
        canReadIssued={false}
      />,
    );
  }

  it('offers Katılımı kapat when core would open finalization', async () => {
    renderFinalize(true);
    expect(await screen.findByRole('button', { name: /Katılımı kapat/ })).toBeEnabled();
  });

  it('puts the keyboard on the tab once the command that asked is gone', async () => {
    const user = userEvent.setup();
    api.finalize.mockResolvedValue(batch('b1', 0, '2026-10-10T10:00:00Z'));
    renderFinalize(true);
    await user.click(await screen.findByRole('button', { name: /Katılımı kapat/ }));
    api.summary.mockResolvedValue(summary(0));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Kapat ve üret' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Katılımı kapat/ })).not.toBeInTheDocument();
    const bar = screen.getByRole('group', { name: 'Sertifika komutları' });
    const tab = bar.closest<HTMLElement>('[tabindex="-1"]');
    await waitFor(() => expect(tab).toContainElement(document.activeElement as HTMLElement));
  });

  it('keeps Katılımı kapat disabled until core would open finalization', async () => {
    renderFinalize(false);
    expect(await screen.findByRole('button', { name: /Katılımı kapat/ })).toBeDisabled();
  });
});

describe('EventCertificatesPanel failed batches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    api.templates.mockResolvedValue([]);
    api.listIssued.mockResolvedValue([]);
  });

  it('lists only batches with failures, newest first', () => {
    const rows = failedBatches([
      batch('old', 1, '2026-10-01T10:00:00Z'),
      batch('ok', 0, '2026-10-03T10:00:00Z'),
      batch('new', 2, '2026-10-02T10:00:00Z'),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['new', 'old']);
  });

  it('retries a failed batch once, after confirming, even on a double click', async () => {
    const user = userEvent.setup();
    api.summary.mockResolvedValueOnce(summary(2)).mockResolvedValue(summary(0));
    api.listBatches.mockResolvedValue([
      batch('b-ok', 0, '2026-10-02T10:00:00Z'),
      batch('b-failed', 2, '2026-10-01T10:00:00Z'),
    ]);
    let finish: (value: CertificateBatch) => void = () => undefined;
    api.retryBatch.mockImplementation(
      () => new Promise<CertificateBatch>((resolve) => (finish = resolve)),
    );
    renderPanel();

    const retry = await screen.findByRole('button', { name: 'Yeniden dene' });
    expect(screen.getAllByRole('button', { name: 'Yeniden dene' })).toHaveLength(1);
    await user.dblClick(retry);
    const confirm = await screen.findByRole('alertdialog', {
      name: '2 başarısız sertifika yeniden üretilsin mi?',
    });
    expect(api.retryBatch).not.toHaveBeenCalled();
    await user.dblClick(within(confirm).getByRole('button', { name: 'Yeniden dene' }));

    expect(api.retryBatch).toHaveBeenCalledTimes(1);
    expect(api.retryBatch).toHaveBeenCalledWith('b-failed');
    expect(retry).toBeDisabled();

    finish({ ...batch('b-failed', 0, '2026-10-01T10:00:00Z'), queuedCount: 2 });
    expect(await screen.findByRole('status')).toHaveTextContent(/^Partide 2 sertifika kuyrukta\.$/);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Yeniden dene' })).not.toBeInTheDocument(),
    );
  });

  it('says how many core took when some have nothing left to make', async () => {
    const user = userEvent.setup();
    api.summary.mockResolvedValueOnce(summary(3)).mockResolvedValue(summary(0));
    // Two waited before: of the three failed core took one
    api.listBatches.mockResolvedValue([
      { ...batch('b1', 3, '2026-10-01T10:00:00Z'), queuedCount: 2 },
    ]);
    api.retryBatch.mockResolvedValue({
      ...batch('b1', 0, '2026-10-01T10:00:00Z'),
      queuedCount: 3,
    });
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yeniden dene' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Partide 3 sertifika kuyrukta. Ötekilerin sertifikası bu arada verilmiş, iptal edilmiş ya da hazırlanıyor.',
    );
  });

  it('says that nothing is left to make, and reads the tab again', async () => {
    const user = userEvent.setup();
    api.summary.mockResolvedValueOnce(summary(1)).mockResolvedValue(summary(0));
    api.listBatches.mockResolvedValue([batch('b1', 1, '2026-10-01T10:00:00Z')]);
    api.retryBatch.mockRejectedValue(new ProblemError(409, 'Conflict'));
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yeniden dene' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Yeniden üretilecek sertifika kalmadı',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Yeniden dene' })).not.toBeInTheDocument(),
    );
  });

  it('does not retry when the confirmation is declined', async () => {
    const user = userEvent.setup();
    api.summary.mockResolvedValue(summary(1));
    api.listBatches.mockResolvedValue([batch('b1', 1, '2026-10-01T10:00:00Z')]);
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(api.retryBatch).not.toHaveBeenCalled();
  });

  it('keeps the tab when the failed batches cannot be read', async () => {
    api.summary.mockResolvedValue(summary(2));
    api.listBatches.mockRejectedValue(new Error('down'));
    renderPanel();
    expect(await screen.findByText('SKY LAB')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Başarısız üretim işleri okunamadı');
    expect(
      within(screen.getByRole('group', { name: 'Özet' })).getByText('Hata'),
    ).toBeInTheDocument();
  });

  it('shows why a retry failed', async () => {
    const user = userEvent.setup();
    api.summary.mockResolvedValue(summary(1));
    api.listBatches.mockResolvedValue([batch('b1', 1, '2026-10-01T10:00:00Z')]);
    api.retryBatch.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Yeniden dene' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu işlem için yetkin yok.');
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeEnabled();
  });

  it('says how many people get a certificate and an e-mail before closing attendance', async () => {
    const user = userEvent.setup();
    api.summary.mockResolvedValue({
      ...summary(0),
      attendanceFinalizedAt: undefined,
      eligibleCount: 7,
    });
    api.listBatches.mockResolvedValue([]);
    api.finalize.mockResolvedValue(batch('b-new', 0, '2026-10-12T10:00:00Z'));
    renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Katılımı kapat ve üret' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Katılım kapatılsın mı?' });
    expect(confirm).toHaveTextContent('7 kişiye sertifika üretilip e-postayla gönderilecek');
    expect(confirm).toHaveTextContent('Katılım yeniden açılmaz');
    expect(api.finalize).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Kapat ve üret' }));
    await waitFor(() => expect(api.finalize).toHaveBeenCalledWith('e1'));
  });

  it.each([
    ['nothing failed', 0, true],
    ['the reader cannot issue', 3, false],
  ])('reads no batches when %s', async (_case, failedCount, canIssue) => {
    api.summary.mockResolvedValue(summary(failedCount));
    renderPanel(canIssue);
    expect(await screen.findByText('SKY LAB')).toBeInTheDocument();
    expect(api.listBatches).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).not.toBeInTheDocument();
  });
});

/** Opens Ada's row menu and picks the item: revoke and reissue live there now. */
async function choose(user: ReturnType<typeof userEvent.setup>, item: string) {
  await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

describe('EventCertificatesPanel issued certificates', () => {
  const issued = {
    id: 'c1',
    eventId: 'e1',
    ticketId: 't1',
    serial: 'SKY-0001',
    recipientName: 'Ada Lovelace',
    recipientEmail: 'ada@example.com',
    eventName: 'GeceKodu',
    ownerTeam: 'GECEKODU',
    verifyUrl: 'https://example.com/v/SKY-0001',
    templateSource: 'clubDefault',
    issuedAt: '2026-10-10T10:00:00Z',
  };

  function renderIssued() {
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="once"
        finalizeOpen
        tickets={[]}
        canIssue
        canBind={false}
        canRevoke
        canReadIssued
      />,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    api.summary.mockResolvedValue(summary(0));
    api.templates.mockResolvedValue([]);
    api.listBatches.mockResolvedValue([]);
  });

  it('says the certificate was revoked', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([issued]);
    api.revoke.mockResolvedValue(undefined);
    renderIssued();
    await choose(user, 'İptal et');
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Ada Lovelace sertifikası iptal edilsin mi?',
    });
    expect(confirm).toHaveTextContent('Yeniden verilmesi sıradaysa o da iptal olur.');
    expect(api.revoke).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Sertifikayı iptal et' }));
    await waitFor(() => expect(api.revoke).toHaveBeenCalledWith('SKY-0001'));
    // A finished write is a toast; the dialog closes
    expect(await screen.findByText('Ada Lovelace sertifikası iptal edildi')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('shows why a revoke failed', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([issued]);
    api.revoke.mockRejectedValue(
      new ProblemError(403, 'Forbidden', { detail: 'missing role certificate:revoke' }),
    );
    renderIssued();
    await choose(user, 'İptal et');
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Sertifikayı iptal et' }));
    // Inside the dialog, which stays open, in Turkish
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(
      'Bu işlem için yetkin yok.',
    );
    expect(confirm).not.toHaveTextContent(/Forbidden|missing role/);
  });

  it('reads the list again once a refused question is closed, not behind it', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([issued]);
    api.revoke.mockRejectedValue(new ProblemError(409, 'Conflict'));
    renderIssued();
    await choose(user, 'İptal et');
    // Somebody else revoked it meanwhile
    api.listIssued.mockResolvedValue([{ ...issued, revokedAt: '2026-10-11T10:00:00Z' }]);
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Sertifikayı iptal et' }));
    await within(confirm).findByRole('alert');
    await act(async () => undefined);
    expect(api.listIssued).toHaveBeenCalledTimes(1);
    await user.click(within(confirm).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.getAllByText('İptal').length).toBeGreaterThan(1));
    expect(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' })).toHaveFocus();
  });

  it('reads nothing again when the reader only leaves the question', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([issued]);
    renderIssued();
    await choose(user, 'İptal et');
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await act(async () => undefined);
    expect(api.listIssued).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Tümü', 'row', "the row's menu"],
    ['Geçerli', 'tab', 'the tab, the row being gone from the view'],
  ])('after a revocation in %s the keyboard is on %s: %s', async (view, on) => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([issued]);
    api.revoke.mockResolvedValue(undefined);
    renderIssued();
    const list = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    await user.click(within(list).getByRole('button', { name: new RegExp(`^${view}`) }));
    await choose(user, 'İptal et');
    api.listIssued.mockResolvedValue([{ ...issued, revokedAt: '2026-10-11T10:00:00Z' }]);
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Sertifikayı iptal et' }));
    await waitFor(() => expect(within(list).queryByText('Geçerli')).toBeInTheDocument());
    await waitFor(() => expect(api.listIssued).toHaveBeenCalledTimes(2));
    const tab = list.closest<HTMLElement>('[tabindex="-1"]');
    await waitFor(() =>
      expect(
        on === 'tab' ? tab : screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }),
      ).toHaveFocus(),
    );
  });

  it('drops an earlier error once a write goes through', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([{ ...issued, revokedAt: '2026-10-11T10:00:00Z' }]);
    api.reissue
      .mockRejectedValueOnce(new ProblemError(403, 'Forbidden'))
      .mockResolvedValueOnce(undefined);
    renderIssued();
    await choose(user, 'Yeniden ver');
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu işlem için yetkin yok.');

    await choose(user, 'Yeniden ver');
    expect(
      await screen.findByText('Ada Lovelace sertifikası yeniden sıraya alındı'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Bu işlem için yetkin yok.')).not.toBeInTheDocument();
  });

  it('says the certificate was issued again', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([{ ...issued, revokedAt: '2026-10-11T10:00:00Z' }]);
    api.reissue.mockResolvedValue(undefined);
    renderIssued();
    await choose(user, 'Yeniden ver');
    expect(
      await screen.findByText('Ada Lovelace sertifikası yeniden sıraya alındı'),
    ).toBeInTheDocument();
  });

  it.each([
    [undefined, 'Ada Lovelace: yeni sertifikası zaten hazırlanıyor'],
    ['certificate_replaced', 'Ada Lovelace: daha yeni bir sertifikası var, listeye bak'],
  ])('takes a reissue already asked for as done (409 %s)', async (code, said) => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([{ ...issued, revokedAt: '2026-10-11T10:00:00Z' }]);
    api.reissue.mockRejectedValue(new ProblemError(409, 'Conflict', { code }));
    renderIssued();
    await choose(user, 'Yeniden ver');
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The list as it is now
    await waitFor(() => expect(api.listIssued).toHaveBeenCalledTimes(2));
  });

  describe('with two revoked certificates of one person', () => {
    const older = { ...issued, revokedAt: '2026-10-11T10:00:00Z' };
    const newer = {
      ...older,
      id: 'c2',
      serial: 'SKY-0002',
      issuedAt: '2026-10-11T10:00:00Z',
      revokedAt: '2026-10-12T10:00:00Z',
    };
    const menuOf = async (user: ReturnType<typeof userEvent.setup>, serial: string) => {
      const cell = await screen.findByText(serial);
      const line = cell.closest<HTMLElement>('tr, li, [role="row"]')!;
      await user.click(within(line).getByRole('button', { name: 'Ada Lovelace: eylemler' }));
      await screen.findByRole('menuitem', { name: 'Doğrulama sayfası' });
    };

    it('gives only the last anew, whichever the list shows first', async () => {
      const user = userEvent.setup();
      api.listIssued.mockResolvedValue([older, newer]);
      api.reissue.mockResolvedValue(undefined);
      renderIssued();
      await menuOf(user, 'SKY-0001');
      expect(screen.queryByRole('menuitem', { name: 'Yeniden ver' })).not.toBeInTheDocument();
      await user.keyboard('{Escape}');
      await menuOf(user, 'SKY-0002');
      await user.click(screen.getByRole('menuitem', { name: 'Yeniden ver' }));
      await waitFor(() => expect(api.reissue).toHaveBeenCalledWith('SKY-0002'));
    });

    it('does not take the older for the last while a search hides the newer', async () => {
      const user = userEvent.setup();
      api.listIssued.mockResolvedValue([newer, older]);
      renderIssued();
      await screen.findByText('SKY-0002');
      await user.type(screen.getByRole('searchbox'), 'SKY-0001');
      await waitFor(() => expect(screen.queryByText('SKY-0002')).not.toBeInTheDocument());
      await menuOf(user, 'SKY-0001');
      expect(screen.queryByRole('menuitem', { name: 'Yeniden ver' })).not.toBeInTheDocument();
    });
  });

  it('finds a certificate by name or code and narrows to the revoked', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([
      issued,
      {
        ...issued,
        id: 'c2',
        serial: 'SKY-0002',
        recipientName: 'Grace Hopper',
        revokedAt: '2026-10-11T10:00:00Z',
      },
    ]);
    renderIssued();
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^İptal/ }));
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
  });

  it('issues by hand from a searchable list of who has none yet', async () => {
    const user = userEvent.setup();
    api.listIssued.mockResolvedValue([issued]);
    api.issue.mockResolvedValue(undefined);
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="once"
        finalizeOpen
        tickets={
          [
            { id: 't1', guestFirstName: 'Ada', guestLastName: 'Lovelace' },
            {
              id: 't2',
              guestFirstName: 'Grace',
              guestLastName: 'Hopper',
              guestEmail: 'g@example.com',
            },
          ] as never
        }
        canIssue
        canBind={false}
        canRevoke
        canReadIssued
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Elle ver' }));
    const drawer = await screen.findByRole('dialog', { name: 'Elle sertifika ver' });
    expect(within(drawer).queryByText('Ada Lovelace')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: /Grace Hopper/ }));
    await waitFor(() => expect(api.issue).toHaveBeenCalledWith('e1', 't2'));
  });
});

describe('EventCertificatesPanel rule card', () => {
  const sessions = [
    { id: 's1', title: 'Açılış', required: true },
    { id: 's2', title: 'Atölye 1' },
    { id: 's3', title: 'Atölye 2' },
    { id: 's4', title: 'Networking', counted: false, sessionType: 'NETWORKING' },
  ].map((row) => ({
    dayId: 'd1',
    sessionType: 'WORKSHOP',
    cancelled: false,
    counted: true,
    required: false,
    ...row,
  }));

  beforeEach(() => {
    jest.clearAllMocks();
    api.summary.mockResolvedValue({ ...summary(0), attendanceFinalizedAt: undefined });
    api.templates.mockResolvedValue([]);
    api.listIssued.mockResolvedValue([]);
    api.listBatches.mockResolvedValue([]);
  });

  function renderRule(canEditRule = false) {
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="count"
        finalizeOpen
        tickets={[]}
        canIssue={false}
        canBind={false}
        canRevoke={false}
        canReadIssued={false}
        canEditRule={canEditRule}
        days={[{ id: 'd1', eventId: 'e1', name: '1. gün' }]}
      />,
    );
  }

  it('says the rule as N of M with the required and uncounted Sessions', async () => {
    api.rule.mockResolvedValueOnce({
      rule: 'count',
      minCount: null,
      effectiveMin: 3,
      countedTotal: 3,
      sessions,
    });
    renderRule();
    expect(
      await screen.findByText('3 oturumdan en az 3 (%100) · Zorunlu: Açılış · 1 oturum sayılmıyor'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kuralı düzenle' })).not.toBeInTheDocument();
  });

  it('opens the rule editor here for who may edit the event', async () => {
    const user = userEvent.setup();
    api.rule.mockResolvedValueOnce({
      rule: 'count',
      minCount: 2,
      effectiveMin: 2,
      countedTotal: 3,
      sessions,
    });
    renderRule(true);
    await user.click(await screen.findByRole('button', { name: 'Kuralı düzenle' }));
    const sheet = await screen.findByRole('dialog', { name: 'Sertifika kuralı' });
    expect(within(sheet).getByRole('spinbutton', { name: 'En az kaç oturum' })).toHaveValue(2);
    expect(within(sheet).getByText('(%67)')).toBeInTheDocument();
  });

  it('offers no rule editor on an older core: the rule is read here alone', async () => {
    renderRule(true);
    expect(await screen.findByText('Oturum sayısı')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kuralı düzenle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Kuralı değiştir' })).not.toBeInTheDocument();
  });
});

describe('EventCertificatesPanel attendance list', () => {
  const year = new Date().getFullYear();
  const opening = { id: 's1', title: 'Açılış' };
  const row = (
    ticketId: string,
    name: string,
    status: string,
    attended: number,
    extra: Record<string, unknown> = {},
  ) => ({
    ticketId,
    name,
    ticketType: 'REGISTERED',
    attended,
    missingRequired: [],
    status,
    certificate: null,
    ...extra,
  });
  const people = {
    countedTotal: 8,
    effectiveMin: 6,
    rule: 'count',
    required: [opening],
    rows: [
      row('t1', 'Ayşe Yılmaz', 'eligible', 7),
      row('t2', 'Burak Demir', 'below', 4),
      row('t3', 'Can Aydın', 'issued', 8, {
        certificate: { serial: 'S1', issuedAt: `${year}-11-20T10:00:00Z` },
      }),
      row('t4', 'Deniz Kaya', 'below', 7, { missingRequired: [opening] }),
      row('t5', 'Ece Şahin', 'queued', 6),
    ],
  };
  const open = {
    ...summary(0),
    attendanceFinalizedAt: undefined,
    eligibleCount: 1,
    countedTotal: 8,
    effectiveMin: 6,
    belowCount: 2,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    api.summary.mockResolvedValue(open);
    api.templates.mockResolvedValue([]);
    api.listIssued.mockResolvedValue([]);
    api.listBatches.mockResolvedValue([]);
    api.attendance.mockResolvedValue(people);
  });

  function renderList(props: { finalizeOpen?: boolean; lastSessionEnded?: boolean } = {}) {
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="count"
        finalizeOpen={props.finalizeOpen ?? true}
        lastSessionEnded={props.lastSessionEnded}
        tickets={[]}
        canIssue
        canBind={false}
        canRevoke={false}
        canReadIssued={false}
      />,
    );
  }

  const list = () => screen.findByRole('region', { name: 'Katılımcılar' });

  it('lists who attended how much, what required Session they missed and where they stand', async () => {
    renderList();
    const section = await list();
    expect(within(section).getAllByText('7/8').length).toBeGreaterThan(0);
    expect(within(section).getAllByText('Açılış').length).toBeGreaterThan(0);
    expect(within(section).getByText('Sırada')).toBeInTheDocument();
    // The person picker is gone: giving by hand is in the row menu
    expect(screen.queryByRole('button', { name: 'Elle ver' })).not.toBeInTheDocument();
  });

  it('keeps the people on screen when they cannot be read again', async () => {
    const user = userEvent.setup();
    api.issue.mockResolvedValue(batch('b1', 0, `${year}-11-24T10:00:00Z`));
    renderList();
    const section = await list();
    api.attendance.mockRejectedValueOnce(new ProblemError(502, 'Bad Gateway'));
    await user.click(within(section).getByRole('button', { name: 'Ayşe Yılmaz: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Elle ver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Elle sertifika ver' });
    await user.click(within(dialog).getByRole('button', { name: 'Ver' }));
    expect(
      await screen.findByText('Sertifika bilgileri yenilenemedi; görünenler eski olabilir.'),
    ).toBeInTheDocument();
    expect(within(section).getByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(screen.queryByText('Katılımcılar yüklenemedi')).not.toBeInTheDocument();
  });

  it("puts the keyboard on the tab once the person's menu is gone", async () => {
    const user = userEvent.setup();
    api.issue.mockResolvedValue(batch('b1', 0, `${year}-11-24T10:00:00Z`));
    renderList();
    const section = await list();
    const menu = within(section).getByRole('button', { name: 'Ayşe Yılmaz: eylemler' });
    await user.click(menu);
    await user.click(await screen.findByRole('menuitem', { name: 'Elle ver' }));
    api.attendance.mockResolvedValue({
      ...people,
      rows: [row('t1', 'Ayşe Yılmaz', 'queued', 7), ...people.rows.slice(1)],
    });
    const dialog = await screen.findByRole('dialog', { name: 'Elle sertifika ver' });
    await user.click(within(dialog).getByRole('button', { name: 'Ver' }));
    await waitFor(() => expect(menu).not.toBeInTheDocument());
    const tab = section.closest<HTMLElement>('[tabindex="-1"]');
    await waitFor(() => expect(tab).toContainElement(document.activeElement as HTMLElement));
  });

  it('narrows to a view and searches by name', async () => {
    const user = userEvent.setup();
    renderList();
    const section = await list();
    await user.click(within(section).getByRole('button', { name: /^Katılımı yetmedi/ }));
    expect(within(section).queryByText('Ayşe Yılmaz')).not.toBeInTheDocument();
    expect(within(section).getByText('Burak Demir')).toBeInTheDocument();
    expect(within(section).getByText('Deniz Kaya')).toBeInTheDocument();
    await user.type(within(section).getByRole('searchbox', { name: 'Katılımcı ara' }), 'deniz');
    expect(within(section).queryByText('Burak Demir')).not.toBeInTheDocument();
    expect(within(section).getByText('Deniz Kaya')).toBeInTheDocument();
  });

  it('asks why below the threshold and sends nothing without it', async () => {
    const user = userEvent.setup();
    api.issue.mockResolvedValue(batch('b1', 0, `${year}-11-24T10:00:00Z`));
    renderList();
    await list();
    await user.click(screen.getByRole('button', { name: 'Burak Demir: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Elle ver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Elle sertifika ver' });
    await user.click(within(dialog).getByRole('button', { name: 'Ver' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Gerekçe yaz.');
    expect(api.issue).not.toHaveBeenCalled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Gerekçe' }), 'Raporlu');
    expect(within(dialog).getByText('7/500')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Ver' }));
    await waitFor(() => expect(api.issue).toHaveBeenCalledWith('e1', 't2', 'Raporlu'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Elle sertifika ver' })).not.toBeInTheDocument(),
    );
  });

  it('gives an eligible row without asking why', async () => {
    const user = userEvent.setup();
    api.issue.mockResolvedValue(batch('b1', 0, `${year}-11-24T10:00:00Z`));
    renderList();
    await list();
    await user.click(screen.getByRole('button', { name: 'Ayşe Yılmaz: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Elle ver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Elle sertifika ver' });
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Ver' }));
    await waitFor(() => expect(api.issue).toHaveBeenCalledWith('e1', 't1', undefined));
  });

  it("shows core's justification refusal under the field", async () => {
    const user = userEvent.setup();
    api.issue.mockRejectedValue(
      new ProblemError(400, 'Bad Request', { code: 'justification_too_long' }),
    );
    renderList();
    await list();
    await user.click(screen.getByRole('button', { name: 'Deniz Kaya: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Elle ver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Elle sertifika ver' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Gerekçe' }), 'Uzun');
    await user.click(within(dialog).getByRole('button', { name: 'Ver' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Gerekçe en çok 500 karakter olabilir.',
    );
  });

  it('counts as eligible and closes for only who has no certificate yet', async () => {
    const user = userEvent.setup();
    // Core counts Can's issued certificate in eligibleCount; closing queues Ayşe and Ece
    api.summary.mockResolvedValue({ ...open, eligibleCount: 3 });
    renderList();
    await list();
    const [card] = screen.getAllByRole('button', { name: /^Uygun/ });
    expect(card).toHaveTextContent('2');
    expect(card).not.toHaveTextContent('3');
    await user.click(screen.getByRole('button', { name: 'Katılımı kapat ve üret' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Katılım kapatılsın mı?' });
    expect(confirm).toHaveTextContent('2 kişiye sertifika üretilip e-postayla gönderilecek');
  });

  it('counts the below threshold beside the eligible, a filter of the list', async () => {
    const user = userEvent.setup();
    renderList();
    const section = await list();
    // The summary card comes first, the view chip under it
    const [card] = screen.getAllByRole('button', { name: /Katılımı yetmedi/ });
    expect(card).toHaveTextContent('2');
    await user.click(card);
    expect(within(section).queryByText('Ayşe Yılmaz')).not.toBeInTheDocument();
    expect(within(section).getByText('Burak Demir')).toBeInTheDocument();
  });

  describe('closing line', () => {
    it('says when attendance closes by itself, with Şimdi kapat beside it', async () => {
      api.summary.mockResolvedValue({ ...open, autoFinalizeAt: `${year}-11-24T16:00:00Z` });
      renderList();
      expect(
        await screen.findByText("Katılım 24 Kasım 19:00'da kendiliğinden kapanacak"),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Şimdi kapat ve üret' })).toBeEnabled();
    });

    it('shows the button alone without a time', async () => {
      renderList();
      expect(await screen.findByRole('button', { name: 'Katılımı kapat ve üret' })).toBeEnabled();
      expect(screen.queryByText(/kendiliğinden kapanacak/)).not.toBeInTheDocument();
    });

    it.each([
      ['auto', 'kendiliğinden'],
      ['manual', 'elle'],
    ])('says it closed (%s) and offers the rescan', async (source, word) => {
      api.summary.mockResolvedValue({
        ...open,
        attendanceFinalizedAt: `${year}-11-24T16:01:00Z`,
        finalizedSource: source,
      });
      renderList();
      expect(
        await screen.findByText(`Katılım kapandı · ${word} · 24 Kasım 19:01`),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /kapat ve üret/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Uygunları yeniden tara' })).toBeEnabled();
    });

    it('opens finalization once the last Session is over, before the Event ends', async () => {
      renderList({ finalizeOpen: false, lastSessionEnded: true });
      expect(await screen.findByRole('button', { name: 'Katılımı kapat ve üret' })).toBeEnabled();
    });

    it('keeps it closed on an older core until the Event ends', async () => {
      api.attendance.mockRejectedValue(new ProblemError(404, 'Not Found'));
      renderList({ finalizeOpen: false, lastSessionEnded: true });
      expect(await screen.findByRole('button', { name: 'Katılımı kapat ve üret' })).toBeDisabled();
      // and the person picker stays
      expect(screen.getByRole('button', { name: 'Elle ver' })).toBeInTheDocument();
    });
  });

  describe('rescan', () => {
    const closed = {
      ...open,
      attendanceFinalizedAt: `${year}-11-24T16:01:00Z`,
      finalizedSource: 'auto',
    };

    it('says how many get a certificate, counted from the list, and queues them', async () => {
      const user = userEvent.setup();
      api.summary.mockResolvedValue(closed);
      api.rescan.mockResolvedValue({ queued: 1 });
      renderList();
      await user.click(await screen.findByRole('button', { name: 'Uygunları yeniden tara' }));
      const confirm = await screen.findByRole('alertdialog', {
        name: 'Uygunlar yeniden taransın mı?',
      });
      // Ayşe alone: Can has one, Ece is queued, Burak and Deniz are below
      expect(confirm).toHaveTextContent('1 kişiye sertifika üretilip e-postayla gönderilecek');
      await user.click(within(confirm).getByRole('button', { name: 'Yeniden tara' }));
      await waitFor(() => expect(api.rescan).toHaveBeenCalledWith('e1'));
      expect(await screen.findByText('1 sertifika sıraya alındı.')).toBeInTheDocument();
    });

    it('is off when no one is left', async () => {
      api.summary.mockResolvedValue(closed);
      api.attendance.mockResolvedValue({ ...people, rows: people.rows.slice(1) });
      renderList();
      expect(await screen.findByRole('button', { name: 'Uygunları yeniden tara' })).toBeDisabled();
    });
  });

  it('pages the list 25 at a time', async () => {
    const user = userEvent.setup();
    api.attendance.mockResolvedValue({
      ...people,
      rows: Array.from({ length: 30 }, (_, i) =>
        row(`t${i}`, `Kişi ${String(i + 1).padStart(2, '0')}`, 'below', 2),
      ),
    });
    renderList();
    const section = await list();
    expect(within(section).getAllByText('1–25 / 30').length).toBeGreaterThan(0);
    expect(within(section).queryByText('Kişi 26')).not.toBeInTheDocument();
    await user.click(within(section).getAllByRole('button', { name: /^(Sayfa|Page) 2$/ })[0]);
    expect(within(section).getByText('Kişi 26')).toBeInTheDocument();
  });
});

describe('EventCertificatesPanel certificate mail', () => {
  const certificate = (serial: string, name: string, mail?: Record<string, unknown>) => ({
    id: serial,
    eventId: 'e1',
    ticketId: `t-${serial}`,
    serial,
    recipientName: name,
    recipientEmail: 'x@example.com',
    eventName: 'GeceKodu',
    ownerTeam: 'GECEKODU',
    verifyUrl: `https://skyl.app/c/${serial}`,
    templateSource: 'clubDefault',
    issuedAt: '2026-11-24T17:00:00Z',
    mail,
  });
  const withMail = { ...summary(0), issuedCount: 3, mailQueuedCount: 0, mailFailedCount: 1 };

  function renderMail(canIssue = true, canRevoke = false) {
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="once"
        finalizeOpen
        tickets={[]}
        canIssue={canIssue}
        canBind={false}
        canRevoke={canRevoke}
        canReadIssued
      />,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    api.summary.mockResolvedValue(withMail);
    api.templates.mockResolvedValue([]);
    api.listBatches.mockResolvedValue([]);
    api.listIssued.mockResolvedValue([
      certificate('S1', 'Ada Lovelace', {
        status: 'failed',
        attempts: 10,
        errorCode: 'skynotify_unreachable',
        updatedAt: '2026-11-24T21:00:00Z',
      }),
      certificate('S2', 'Grace Hopper', {
        status: 'sent',
        attempts: 1,
        sentAt: '2026-11-24T17:01:00Z',
        updatedAt: '2026-11-24T17:01:00Z',
      }),
      certificate('S3', 'Alan Turing'),
    ]);
  });

  it("shows each certificate's mail and counts the failed", async () => {
    renderMail();
    const list = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    expect(within(list).getAllByText('Gönderilemedi').length).toBeGreaterThan(0);
    expect(within(list).getAllByText('Gönderildi').length).toBeGreaterThan(0);
    // Why, in words, never the code
    expect(within(list).getAllByText("Notify'a ulaşılamadı").length).toBeGreaterThan(0);
    expect(screen.queryByText(/skynotify_/)).not.toBeInTheDocument();
    expect(screen.getByText('1 gönderilemedi')).toBeInTheDocument();
  });

  it('resends the failed after confirming, and says what was queued', async () => {
    const user = userEvent.setup();
    api.resendEventMails.mockResolvedValue({ queued: 1, alreadyQueued: 0 });
    renderMail();
    await user.click(await screen.findByRole('button', { name: 'Diğer sertifika eylemleri' }));
    await user.click(
      await screen.findByRole('menuitem', {
        name: 'Postayı gönderilemeyenlere yeniden gönder (1)',
      }),
    );
    const confirm = await screen.findByRole('alertdialog', {
      name: '1 kişiye sertifika postası yeniden gönderilsin mi?',
    });
    expect(api.resendEventMails).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Yeniden gönder' }));
    await waitFor(() => expect(api.resendEventMails).toHaveBeenCalledWith('e1', 'failed'));
    expect(await screen.findByText('1 posta sıraya alındı.')).toBeInTheDocument();
  });

  it('resends everyone on its own command', async () => {
    const user = userEvent.setup();
    api.resendEventMails.mockResolvedValue({ queued: 2, alreadyQueued: 1 });
    renderMail();
    await user.click(await screen.findByRole('button', { name: 'Diğer sertifika eylemleri' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Postayı herkese yeniden gönder' }),
    );
    const confirm = await screen.findByRole('alertdialog', {
      name: '3 kişiye sertifika postası yeniden gönderilsin mi?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Yeniden gönder' }));
    await waitFor(() => expect(api.resendEventMails).toHaveBeenCalledWith('e1', 'all'));
    expect(
      await screen.findByText('2 posta sıraya alındı. 1 kişinin postası zaten sırada.'),
    ).toBeInTheDocument();
  });

  it("resends one person's mail from the row", async () => {
    const user = userEvent.setup();
    api.resendMail.mockResolvedValue({ queued: 1, alreadyQueued: 0 });
    renderMail();
    await choose(user, 'Postayı yeniden gönder');
    await waitFor(() => expect(api.resendMail).toHaveBeenCalledWith('S1', expect.any(String)));
    expect(await screen.findByText('Ada Lovelace için posta sıraya alındı')).toBeInTheDocument();
  });

  it('asks again with the same key until core has answered', async () => {
    const user = userEvent.setup();
    const answers = [
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => Promise.reject(new ProblemError(502, 'Bad Gateway')),
      () => Promise.resolve({ queued: 1, alreadyQueued: 0, replayed: true }),
      () =>
        Promise.reject(
          new ProblemError(429, 'Too Many Requests', {
            code: 'certificate_resend_rate_limited',
            detail: 'Bu sertifika son bir saatte 3 kez gönderildi.',
            fields: { retryAfterSeconds: 3600 },
          }),
        ),
      () => Promise.resolve({ queued: 1, alreadyQueued: 0 }),
    ];
    api.resendMail.mockReset();
    renderMail();
    for (const [index, answer] of answers.entries()) {
      api.resendMail.mockImplementationOnce(answer);
      await choose(user, 'Postayı yeniden gönder');
      await waitFor(() => expect(api.resendMail).toHaveBeenCalledTimes(index + 1));
      if (index === 2)
        expect(
          await screen.findByText('Ada Lovelace için posta zaten sıraya alınmıştı'),
        ).toBeInTheDocument();
      if (index === 3)
        expect(
          await screen.findByText(
            'Bu sertifika son bir saatte 3 kez gönderildi. 1 saat sonra tekrar dene.',
          ),
        ).toBeInTheDocument();
    }
    const keys = api.resendMail.mock.calls.map(([, key]) => key);
    expect(keys[0]).toEqual(expect.any(String));
    expect(keys.slice(1, 3)).toEqual([keys[0], keys[0]]);
    expect(new Set(keys).size).toBe(3);
  });

  /** The next read of the certificates, answered when told. */
  function nextRead() {
    let answer!: (rows: unknown[]) => void;
    let fail!: (cause: unknown) => void;
    api.listIssued.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        answer = resolve;
        fail = reject;
      }),
    );
    return { answer: (rows: unknown[]) => act(async () => answer(rows)), fail };
  }
  const queued = [certificate('S1', 'Ada Lovelace', { status: 'queued', attempts: 0 })];

  it.each([
    ['a success', undefined, null],
    ['a lost answer', new TypeError('Failed to fetch'), 'Sunucuya ulaşılamadı'],
    ['a refusal', new ProblemError(409, 'Conflict'), 'Kayıt şu anki durumunda buna uygun değil'],
  ])('reads the list again behind the one on screen after %s', async (_, cause, said) => {
    const user = userEvent.setup();
    if (cause) api.resendMail.mockRejectedValueOnce(cause);
    else api.resendMail.mockResolvedValueOnce({ queued: 1, alreadyQueued: 0 });
    renderMail();
    const list = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    const read = nextRead();
    await choose(user, 'Postayı yeniden gönder');
    await waitFor(() => expect(api.listIssued).toHaveBeenCalledTimes(2));
    // While core is still being read: the same list, the error, the keyboard where it was
    expect(list).toBeInTheDocument();
    if (said !== null) expect(await screen.findByRole('alert')).toHaveTextContent(said);
    const menu = within(list).getByRole('button', { name: 'Ada Lovelace: eylemler' });
    await waitFor(() => expect(menu).toHaveFocus());
    await read.answer(queued);
    expect(within(list).getAllByText('Sırada').length).toBeGreaterThan(0);
    expect(menu).toHaveFocus();
    if (said !== null) expect(screen.getByRole('alert')).toHaveTextContent(said);
  });

  it('keeps the list on screen and says it may be old when it cannot be read again', async () => {
    const user = userEvent.setup();
    api.resendMail.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderMail();
    const list = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    api.listIssued.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await choose(user, 'Postayı yeniden gönder');
    const old = 'Sertifika bilgileri yenilenemedi; görünenler eski olabilir.';
    expect(await screen.findByText(old)).toBeInTheDocument();
    expect(screen.getByText(/^Sunucuya ulaşılamadı/)).toBeInTheDocument();
    expect(within(list).getByText('Ada Lovelace')).toBeInTheDocument();
    api.listIssued.mockResolvedValue(queued);
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(screen.queryByText(old)).not.toBeInTheDocument());
    expect(within(list).getAllByText('Sırada').length).toBeGreaterThan(0);
    // The button is gone: the keyboard goes on from the tab
    await waitFor(() => expect(document.activeElement).toContainElement(list));
    expect(document.body).not.toHaveFocus();
  });

  it('lets an earlier read that comes late change nothing', async () => {
    const user = userEvent.setup();
    api.resendMail.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    renderMail();
    const list = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    const late = nextRead();
    await choose(user, 'Postayı yeniden gönder');
    await waitFor(() => expect(api.listIssued).toHaveBeenCalledTimes(2));
    api.listIssued.mockResolvedValue(queued);
    await choose(user, 'Postayı yeniden gönder');
    await waitFor(() => expect(within(list).getAllByText('Sırada').length).toBeGreaterThan(0));
    await late.answer([certificate('S2', 'Grace Hopper')]);
    expect(within(list).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(list).queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('leaves the keyboard alone when the list arrives behind an open question', async () => {
    const user = userEvent.setup();
    renderMail(true, true);
    const list = await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    api.resendMail.mockResolvedValueOnce({ queued: 1, alreadyQueued: 0 });
    const read = nextRead();
    await choose(user, 'Postayı yeniden gönder');
    await waitFor(() => expect(api.listIssued).toHaveBeenCalledTimes(2));
    await choose(user, 'İptal et');
    await screen.findByRole('alertdialog');
    // As a browser does once the question's button goes off
    act(() => (document.activeElement as HTMLElement).blur());
    await read.answer(queued);
    expect(within(list).getAllByText('Sırada').length).toBeGreaterThan(0);
    expect(document.body).toHaveFocus();
  });

  it('offers no resend on an older core, nor to who may not issue', async () => {
    api.summary.mockResolvedValue({ ...summary(0), issuedCount: 3 });
    renderMail();
    await screen.findByRole('region', { name: 'Verilen sertifikalar' });
    // Örnek PDF is on the template row: with no resend the bar keeps no menu
    await screen.findByRole('group', { name: 'Şablon eylemleri' });
    expect(
      screen.queryByRole('button', { name: 'Diğer sertifika eylemleri' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /yeniden gönder/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Posta')).not.toBeInTheDocument();
  });

  it('draws Örnek PDF once, on the template row', async () => {
    renderMail();
    const row = await screen.findByRole('group', { name: 'Şablon eylemleri' });
    expect(within(row).getByRole('button', { name: 'Örnek PDF' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Örnek PDF' })).toHaveLength(1);
  });

  it('says when everyone was sent to too recently', async () => {
    const user = userEvent.setup();
    const { ProblemError: Problem } = jest.requireActual('@/lib/api/core');
    api.resendEventMails.mockRejectedValue(
      new Problem(429, 'Too Many Requests', { code: 'resend_too_soon' }),
    );
    renderMail();
    await user.click(await screen.findByRole('button', { name: 'Diğer sertifika eylemleri' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Postayı herkese yeniden gönder' }),
    );
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Yeniden gönder' }));
    expect(
      await screen.findByText('Herkese yeniden gönderme 10 dakikada bir yapılabilir.'),
    ).toBeInTheDocument();
  });
});

describe('EventCertificatesPanel without the figures', () => {
  it('opens the sample from the bar while the template is still being read', async () => {
    jest.clearAllMocks();
    const pdf = new Blob(['%PDF']);
    api.summary.mockResolvedValue(summary(0));
    api.templates.mockResolvedValue([]);
    api.listIssued.mockResolvedValue([]);
    api.listBatches.mockResolvedValue([]);
    api.eventTemplate.mockReturnValueOnce(new Promise(() => {}));
    api.previewEvent.mockResolvedValue(pdf);
    renderPanel();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Örnek PDF' }));
    await waitFor(() => expect(openPdf).toHaveBeenCalledWith(pdf, 'ornek-sertifika-gecekodu.pdf'));
  });

  it('shows the rule and the template when core refuses the figures (403)', async () => {
    jest.clearAllMocks();
    api.summary.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    api.listIssued.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    api.templates.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    render(
      <EventCertificatesPanel
        eventId="e1"
        eventName="GeceKodu"
        ownerTeam="GECEKODU"
        attendanceRule="once"
        finalizeOpen
        tickets={[]}
        canIssue={false}
        canBind
        canRevoke={false}
        canReadIssued
        canEditEvent
      />,
    );
    expect(await screen.findByRole('heading', { name: 'Kural ve şablon' })).toBeInTheDocument();
    expect(screen.queryByText('Sertifika bilgileri yüklenemedi')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Katılımı kapat/ })).not.toBeInTheDocument();
  });
});
