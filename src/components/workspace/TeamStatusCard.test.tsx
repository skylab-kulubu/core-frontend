import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TeamStatusCard } from '@/components/workspace/TeamStatusCard';
import { teamStatusApi } from '@/lib/api/club-overview';
import { ProblemError } from '@/lib/api/core';
import { statusUpdate } from '@/test/club-overview';

jest.mock('@/lib/api/club-overview', () => ({
  ...jest.requireActual('@/lib/api/club-overview'),
  teamStatusApi: { list: jest.fn(), write: jest.fn() },
}));
jest.mock('@/lib/ui/use-notify', () => ({
  useNotify: () => ({ success: jest.fn() }),
}));

const api = teamStatusApi as jest.Mocked<typeof teamStatusApi>;

// jsdom has no PointerEvent; base-ui's Radio sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});
beforeEach(() => {
  jest.clearAllMocks();
  api.list.mockResolvedValue([
    statusUpdate(),
    statusUpdate({ id: 's0', status: 'on_track', note: 'İyi gidiyor', author: null }),
  ]);
});

it('shows the last status, the ones before it on request, and what core counts now', async () => {
  const user = userEvent.setup();
  render(
    <TeamStatusCard
      teamId="t1"
      canWrite={false}
      alerts={[
        { code: 'low_attendance', value: 0.5, threshold: 0.6, since: null },
        { code: 'no_status', value: 31, threshold: 30, since: null },
      ]}
    />,
  );
  expect(await screen.findByText('Vize haftası')).toBeInTheDocument();
  expect(screen.getByText('Riskli')).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Uyarılar' })).toHaveTextContent(
    /^Son 4 haftada devam %50$/,
  );
  expect(screen.queryByText('İyi gidiyor')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Önceki durumlar (1)' }));
  expect(screen.getByText('İyi gidiyor')).toBeInTheDocument();
  expect(screen.getByText(/Silinmiş kullanıcı/)).toBeInTheDocument();
});

it('has no writing for whoever only reads the Team (DK)', async () => {
  render(<TeamStatusCard teamId="t1" canWrite={false} alerts={[]} />);
  await screen.findByText('Vize haftası');
  expect(screen.queryByRole('button', { name: 'Durumu güncelle' })).not.toBeInTheDocument();
});

it('writes a new status, which becomes the last', async () => {
  const user = userEvent.setup();
  api.write.mockResolvedValue(
    statusUpdate({ id: 's2', status: 'off_track', note: 'Lider değişti' }),
  );
  render(<TeamStatusCard teamId="t1" canWrite alerts={[]} />);
  await user.click(await screen.findByRole('button', { name: 'Durumu güncelle' }));
  await user.click(await screen.findByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Durumu seç.');
  expect(api.write).not.toHaveBeenCalled();
  await user.click(screen.getByRole('radio', { name: 'Yolunda değil' }));
  expect(screen.getByRole('textbox', { name: 'Not' })).toHaveAccessibleDescription(
    'YK ve DK da görür, sonradan silinmez. Kişi adı ya da sağlık bilgisi yazma.',
  );
  await user.type(screen.getByRole('textbox', { name: 'Not' }), ' Lider değişti ');
  await user.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(api.write).toHaveBeenCalledWith('t1', { status: 'off_track', note: 'Lider değişti' }),
  );
  expect(await screen.findByText('Önceki durumlar (2)')).toBeInTheDocument();
});

it('keeps the drawer and says why when core refuses', async () => {
  const user = userEvent.setup();
  api.write.mockRejectedValue(new ProblemError(403, 'x', { code: 'workspace_forbidden' }));
  render(<TeamStatusCard teamId="t1" canWrite alerts={[]} />);
  await user.click(await screen.findByRole('button', { name: 'Durumu güncelle' }));
  await user.click(await screen.findByRole('radio', { name: 'Yolunda' }));
  await user.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
  expect(screen.getByRole('radio', { name: 'Yolunda' })).toBeInTheDocument();
});

it('is not there with a core that has no statuses', async () => {
  api.list.mockRejectedValue(new ProblemError(404, 'Not Found'));
  const { container } = render(<TeamStatusCard teamId="t1" canWrite alerts={[]} />);
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});
