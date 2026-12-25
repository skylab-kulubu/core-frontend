import { render, screen } from '@testing-library/react';
import React from 'react';
import ResourcePage from '@/app/(authorized)/(panel)/my-teams/[id]/resources/[resourceId]/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { learningApi } from '@/lib/api/workspace-learning';
import { noteResource, resource } from '@/test/team-learning';
import { summaryFor, TEAM } from '@/test/team-tasks';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab', resourceId: 'r3' }),
  usePathname: () => '/my-teams/airlab/resources/r3',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { groups: [] } }) }));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/workspace-learning', () => ({
  learningApi: { resource: jest.fn(), courses: jest.fn() },
}));

const api = learningApi as jest.Mocked<typeof learningApi>;

beforeEach(() => {
  jest.clearAllMocks();
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role: 'member' },
    summary: summaryFor('member'),
    summaryFailed: false,
    groupPages: false,
    reload: jest.fn(),
  });
});

it('draws a note as text: no HTML and no script address in it runs', async () => {
  api.resource.mockResolvedValue(
    noteResource({
      note: [
        '**Kalın** ve <img src=x onerror="alert(1)">',
        '[tıkla](javascript:alert(1))',
        '[belge](https://ornek.test/a)',
      ].join('\n\n'),
    }),
  );
  const { container } = render(<ResourcePage />);
  expect(await screen.findByText('Kalın')).toBeInTheDocument();
  expect(container.querySelector('img, script')).toBeNull();
  expect(container).toHaveTextContent('<img src=x onerror="alert(1)">');
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    'https://ornek.test/a',
  ]);
  expect(screen.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
});

it('lets who may change it do so from here', async () => {
  api.resource.mockResolvedValue(noteResource({ note: 'x', can: { edit: true } }));
  render(<ResourcePage />);
  expect(await screen.findByRole('button', { name: 'Düzenle' })).toBeInTheDocument();
});

it('opens a link’s page too, and says when it cannot be read', async () => {
  api.resource.mockResolvedValue(resource());
  const view = render(<ResourcePage />);
  expect(await screen.findByRole('link', { name: /CS231n/ })).toHaveAttribute(
    'href',
    'https://cs231n.github.io/',
  );
  view.unmount();
  api.resource.mockRejectedValue(new ProblemError(503, 'x', { code: 'directory_unavailable' }));
  render(<ResourcePage />);
  expect(await screen.findByText(/Ekip bilgisi şu an okunamıyor/)).toBeInTheDocument();
});
