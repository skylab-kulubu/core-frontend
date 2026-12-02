import { peopleInScope } from '@/components/workspace/team-roster';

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
