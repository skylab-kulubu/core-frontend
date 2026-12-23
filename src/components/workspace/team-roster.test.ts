import { renderHook, waitFor } from '@testing-library/react';
import { peopleInScope, useScopePeople } from '@/components/workspace/team-roster';
import { identityApi } from '@/lib/api/identity';

jest.mock('@/lib/api/identity', () => ({ identityApi: { members: jest.fn() } }));

const ROSTER = [
  { id: 'u1', name: 'Ege Kurt', subTeams: ['cv'] },
  { id: 'u2', name: 'Elif Tan', subTeams: ['rl'] },
  { id: 'u3', name: 'Kaan Öztürk', subTeams: [] },
];

it('keeps only the people named inside a narrower scope', () => {
  expect(peopleInScope(ROSTER, ['cv'], ['u1', 'u2', 'u3'])).toEqual(['u1']);
  expect(peopleInScope(ROSTER, ['cv', 'rl'], ['u1', 'u2'])).toEqual(['u1', 'u2']);
  // The whole Team takes everyone named
  expect(peopleInScope(ROSTER, [], ['u1', 'u3'])).toEqual(['u1', 'u3']);
  // Without a roster the names stay; core checks them
  expect(peopleInScope([], ['cv'], ['u9'])).toEqual(['u9']);
});

it('reads each Sub-team of the scope, a person in two of them once', async () => {
  const ada = { id: 'u1', firstName: 'Ada', lastName: 'Ateş', email: '' };
  const cem = { id: 'u2', firstName: 'Cem', lastName: 'Tan', email: '' };
  (identityApi.members as jest.Mock).mockImplementation(async (id: string) => {
    if (id === 'cv') return [ada];
    if (id === 'rl') return [ada, cem];
    throw new Error('forbidden');
  });
  const scope = ['cv', 'rl', 'nlp'];
  const { result } = renderHook(() => useScopePeople(scope));
  await waitFor(() =>
    expect(result.current.map((person) => person.name)).toEqual(['Ada Ateş', 'Cem Tan']),
  );
});
