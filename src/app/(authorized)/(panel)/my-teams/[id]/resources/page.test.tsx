import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import ResourcesPage from '@/app/(authorized)/(panel)/my-teams/[id]/resources/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { identityApi } from '@/lib/api/identity';
import { mediaApi } from '@/lib/api/media';
import { ProblemError } from '@/lib/api/core';
import { learningApi } from '@/lib/api/workspace-learning';
import { workspacesApi, type WorkspaceRole, type WorkspaceSettings } from '@/lib/api/workspaces';
import { course, fileResource, noteResource, resource } from '@/test/team-learning';
import { summaryFor, TEAM } from '@/test/team-tasks';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => '/my-teams/airlab/resources',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { groups: [] } }) }));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/media', () => ({ mediaApi: { upload: jest.fn() } }));
jest.mock('@/lib/api/identity', () => ({ identityApi: { setTeamSettings: jest.fn() } }));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { summary: jest.fn() },
}));
jest.mock('@/lib/api/workspace-learning', () => ({
  learningApi: {
    courses: jest.fn(),
    resources: jest.fn(),
    resource: jest.fn(),
    createResource: jest.fn(),
    updateResource: jest.fn(),
    resourceLink: jest.fn(),
  },
}));

const api = learningApi as jest.Mocked<typeof learningApi>;
const upload = mediaApi.upload as jest.Mock;
const reload = jest.fn();
const summaryRead = workspacesApi.summary as jest.Mock;

function workspace(role: WorkspaceRole, settings: Partial<WorkspaceSettings> = {}) {
  const summary = summaryFor(role);
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role },
    summary: { ...summary, settings: { ...summary.settings, ...settings } },
    summaryFailed: false,
    groupPages: role === 'leader',
    reload,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  summaryRead.mockResolvedValue(summaryFor('member'));
  api.courses.mockResolvedValue([course()]);
  api.resources.mockResolvedValue([
    resource({ moduleId: 'm2' }),
    fileResource(),
    noteResource({ can: { edit: true } }),
  ]);
});

const listed = () =>
  ['CS231n', 'CNN sunumu', 'Kurulum notu'].filter((title) => screen.queryByText(title));

it('lists links, files and notes, narrowed by kind, tag and module', async () => {
  workspace('member');
  render(<ResourcesPage />);
  expect(await screen.findByRole('link', { name: /CS231n/ })).toHaveAttribute(
    'href',
    'https://cs231n.github.io/',
  );
  expect(listed()).toHaveLength(3);
  await userEvent.click(screen.getByRole('button', { name: /^Not/ }));
  expect(listed()).toEqual(['Kurulum notu']);
  await userEvent.click(screen.getByRole('button', { name: /^Hepsi/ }));
  fireEvent.change(screen.getByLabelText('Etiket'), { target: { value: 'cnn' } });
  expect(listed()).toEqual(['CS231n', 'CNN sunumu']);
  fireEvent.change(await screen.findByLabelText('Modül'), { target: { value: 'm2' } });
  expect(listed()).toEqual(['CS231n']);
});

it('asks core for a text, and keeps every tag to choose from', async () => {
  workspace('member');
  render(<ResourcesPage />);
  await screen.findByText('CS231n');
  api.resources.mockResolvedValue([]);
  fireEvent.change(screen.getByLabelText('Kaynak ara'), { target: { value: 'çizge' } });
  await waitFor(() =>
    expect(api.resources).toHaveBeenLastCalledWith('airlab', { q: 'çizge', archived: true }),
  );
  expect(await screen.findByText('Bu süzgeçte sonuç yok')).toBeInTheDocument();
  expect(within(screen.getByLabelText('Etiket')).getByText('python')).toBeInTheDocument();
});

it('opens no address that is not http(s)', async () => {
  workspace('member');
  api.resources.mockResolvedValue([resource({ url: 'javascript:alert(1)' })]);
  render(<ResourcesPage />);
  expect((await screen.findByText('CS231n')).closest('a, button')).toBeNull();
});

it('opens a clean file through its own link, a scanned one not yet', async () => {
  workspace('member');
  const file = { ...fileResource().file!, scan: 'pending' as const };
  api.resources.mockResolvedValue([
    fileResource(),
    fileResource({ id: 'r9', title: 'Yeni sunum', file }),
  ]);
  api.resourceLink.mockResolvedValue({ url: 'https://files.test/x', expiresAt: '' });
  const view = { opener: window, location: { href: '' }, close: jest.fn() };
  jest.spyOn(window, 'open').mockReturnValue(view as unknown as Window);
  render(<ResourcesPage />);
  await userEvent.click(await screen.findByRole('button', { name: /CNN sunumu/ }));
  await waitFor(() => expect(view.location.href).toBe('https://files.test/x'));
  expect(view.opener).toBeNull();
  expect(screen.queryByRole('button', { name: /Yeni sunum/ })).not.toBeInTheDocument();
  expect(screen.getByText(/taranıyor/)).toBeInTheDocument();
});

it('says a file’s tab was blocked, and offers the file’s address', async () => {
  workspace('member');
  api.resources.mockResolvedValue([fileResource()]);
  api.resourceLink.mockResolvedValue({
    url: 'https://files.test/x',
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
  });
  const open = jest.spyOn(window, 'open').mockReturnValue(null);
  render(<ResourcesPage />);
  await userEvent.click(await screen.findByRole('button', { name: /CNN sunumu/ }));
  expect(await screen.findByText('Sekme açılamadı.')).toBeInTheDocument();
  expect(open).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: 'Dosyayı aç' }));
  expect(open).toHaveBeenLastCalledWith('https://files.test/x', '_blank', 'noopener,noreferrer');
  open.mockRestore();
});

async function openForm(kind: string) {
  await userEvent.click((await screen.findAllByRole('button', { name: 'Kaynak ekle' }))[0]);
  const drawer = within(await screen.findByRole('dialog', { name: 'Kaynak ekle' }));
  fireEvent.change(drawer.getByLabelText('Tür'), { target: { value: kind } });
  return drawer;
}

it('lets a member add a link to a module', async () => {
  workspace('member');
  api.createResource.mockResolvedValue(resource());
  render(<ResourcesPage />);
  const drawer = await openForm('link');
  fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'CS231n' } });
  fireEvent.change(drawer.getByLabelText('Bağlantı'), { target: { value: 'https://a.b' } });
  fireEvent.change(drawer.getByLabelText(/^Etiketler/), { target: { value: '#cnn, ders' } });
  fireEvent.change(await drawer.findByLabelText('Modül (isteğe bağlı)'), {
    target: { value: 'm2' },
  });
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  await waitFor(() =>
    expect(api.createResource).toHaveBeenCalledWith('airlab', {
      kind: 'link',
      title: 'CS231n',
      url: 'https://a.b',
      tags: ['cnn', 'ders'],
      moduleId: 'm2',
      scope: [],
    }),
  );
});

it('adds a file once it is uploaded, for this purpose', async () => {
  workspace('member');
  upload.mockResolvedValue({ id: 'media-7' });
  api.createResource.mockResolvedValue(fileResource());
  render(<ResourcesPage />);
  const drawer = await openForm('file');
  const file = new File(['x'], 'cnn.pptx');
  fireEvent.change(drawer.getByLabelText('Dosya yükle', { selector: 'input' }), {
    target: { files: [file] },
  });
  await waitFor(() => expect(upload).toHaveBeenCalledWith(file, 'team_resource'));
  // Named after the file until the reader names it
  expect(drawer.getByLabelText('Başlık')).toHaveValue('cnn');
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  await waitFor(() =>
    expect(api.createResource).toHaveBeenCalledWith(
      'airlab',
      expect.objectContaining({ kind: 'file', title: 'cnn', mediaId: 'media-7' }),
    ),
  );
});

it('does not send a file where members add no longer, and reads the Team again', async () => {
  workspace('member');
  const now = summaryFor('member');
  summaryRead.mockResolvedValue({ ...now, settings: { ...now.settings, memberResources: false } });
  render(<ResourcesPage />);
  const drawer = await openForm('file');
  fireEvent.change(drawer.getByLabelText('Dosya yükle', { selector: 'input' }), {
    target: { files: [new File(['x'], 'cnn.pdf')] },
  });
  // The file row's own line: the upload's live region says the same a moment later
  expect(await drawer.findByText(/yalnız yönetenler ekler/, { selector: 'p' })).toBeInTheDocument();
  expect(upload).not.toHaveBeenCalled();
  // Not the read kept a moment for the page
  expect(summaryRead).toHaveBeenCalledWith('airlab', true);
  expect(reload).toHaveBeenCalled();
});

it('says only managers add when that is so by the time the form is sent', async () => {
  workspace('member');
  const view = render(<ResourcesPage />);
  const drawer = await openForm('link');
  fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'CS231n' } });
  fireEvent.change(drawer.getByLabelText('Bağlantı'), { target: { value: 'https://a.b' } });
  workspace('member', { memberResources: false });
  view.rerender(<ResourcesPage />);
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  expect(await drawer.findByText(/yalnız yönetenler ekler/)).toBeInTheDocument();
  expect(api.createResource).not.toHaveBeenCalled();
});

it('reads the Team again when core refuses a member’s link', async () => {
  workspace('member');
  api.createResource.mockRejectedValue(new ProblemError(403, 'x', { code: 'resources_closed' }));
  render(<ResourcesPage />);
  const drawer = await openForm('link');
  fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'CS231n' } });
  fireEvent.change(drawer.getByLabelText('Bağlantı'), { target: { value: 'https://a.b' } });
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  expect(await drawer.findByText(/yalnız yönetenler ekler/)).toBeInTheDocument();
  expect(reload).toHaveBeenCalled();
});

it('says why a file was not uploaded, and adds nothing without one', async () => {
  workspace('member');
  upload.mockRejectedValue(new ProblemError(415, 'x', { code: 'media_type_not_allowed' }));
  render(<ResourcesPage />);
  const drawer = await openForm('file');
  fireEvent.change(drawer.getByLabelText('Dosya yükle', { selector: 'input' }), {
    target: { files: [new File(['x'], 'cnn.pdf')] },
  });
  // The file row's own line: the upload's live region says the same a moment later
  expect(
    await drawer.findByText(/Bu dosya türü kabul edilmiyor/, { selector: 'p' }),
  ).toBeInTheDocument();
  await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
  expect(await drawer.findByText('Dosyayı yükle.')).toBeInTheDocument();
  expect(api.createResource).not.toHaveBeenCalled();
});

it('changes one’s own note, read whole first, and archives it', async () => {
  workspace('member');
  api.resource.mockResolvedValue(noteResource({ note: 'Önce venv aç.', can: { edit: true } }));
  api.updateResource.mockResolvedValue(noteResource());
  render(<ResourcesPage />);
  // Only theirs has the menu
  const menu = await screen.findByRole('button', { name: /: eylemler$/ });
  await userEvent.click(menu);
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Düzenle' }));
  const drawer = within(await screen.findByRole('dialog', { name: 'Kaynağı düzenle' }));
  expect(drawer.getByLabelText('Not')).toHaveValue('Önce venv aç.');
  expect(drawer.queryByLabelText('Tür')).not.toBeInTheDocument();
  fireEvent.change(drawer.getByLabelText('Not'), { target: { value: 'Yeni' } });
  await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(api.updateResource).toHaveBeenCalledWith('airlab', 'r3', { note: 'Yeni' }),
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Kaynağı düzenle' })).not.toBeInTheDocument(),
  );

  await userEvent.click(screen.getByRole('button', { name: 'Kurulum notu: eylemler' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Arşivle' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Arşivle' }));
  await waitFor(() =>
    expect(api.updateResource).toHaveBeenLastCalledWith('airlab', 'r3', { archived: true }),
  );
});

it('brings an archived one back', async () => {
  workspace('member');
  api.resources.mockResolvedValue([
    noteResource({ archivedAt: '2026-12-05T10:00:00Z', can: { edit: true } }),
  ]);
  api.updateResource.mockResolvedValue(noteResource());
  render(<ResourcesPage />);
  await userEvent.click(await screen.findByRole('button', { name: /^Arşiv/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Kurulum notu: eylemler' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Arşivden çıkar' }));
  await waitFor(() =>
    expect(api.updateResource).toHaveBeenCalledWith('airlab', 'r3', { archived: false }),
  );
});

it('is only read where the Team keeps its library to its managers', async () => {
  workspace('member', { memberResources: false });
  api.resources.mockResolvedValue([]);
  render(<ResourcesPage />);
  expect(await screen.findByText('Kaynak yok')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kaynak ekle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ayarlar' })).not.toBeInTheDocument();
});

it('lets the Team’s manager close it to members', async () => {
  // jsdom has no PointerEvent; base-ui's switch sends one to its hidden input on a click
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
  workspace('leader');
  (identityApi.setTeamSettings as jest.Mock).mockResolvedValue({});
  render(<ResourcesPage />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ayarlar' }));
  const drawer = within(await screen.findByRole('dialog', { name: 'Kaynak ayarları' }));
  await userEvent.click(drawer.getByRole('switch', { name: /Üyeler kaynak ekleyebilir/ }));
  await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(identityApi.setTeamSettings).toHaveBeenCalledWith('airlab', { memberResources: false }),
  );
  await waitFor(() => expect(reload).toHaveBeenCalled());
});

it('says resources are not there where core answers 404', async () => {
  workspace('member');
  api.resources.mockRejectedValue(new ProblemError(404, 'Not Found'));
  render(<ResourcesPage />);
  expect(await screen.findByText('Kaynaklar henüz açık değil')).toBeInTheDocument();
});
