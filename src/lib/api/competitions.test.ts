import { coreFetch } from '@/lib/api/core';
import { competitionsApi, parsePoints, pointsProblem, pointsText } from '@/lib/api/competitions';
import { seriesApi } from '@/lib/api/series';

jest.mock('@/lib/api/core', () => ({ coreFetch: jest.fn() }));

describe('competitionsApi', () => {
  it('reads the corrections past the read cache: another manager may have written one', () => {
    void competitionsApi.adjustments('c1');
    expect(coreFetch).toHaveBeenCalledWith('/v1/competitions/c1/adjustments', {
      cache: 'no-store',
    });
  });

  it('previews, publishes and hides on the result addresses', () => {
    void competitionsApi.previewResult('c1');
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results/preview', {
      cache: 'no-store',
    });
    void competitionsApi.publishResult('c1', { basedOn: 'ozet', reason: 'Ceza işlendi' });
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results', {
      method: 'POST',
      body: '{"basedOn":"ozet","reason":"Ceza işlendi"}',
    });
    void competitionsApi.result('c1', 2);
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results/2', {
      cache: 'no-store',
    });
    void seriesApi.hideName('s1', 'n1');
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/series/s1/names/n1/hide', { method: 'POST' });
    void seriesApi.showName('s1', 'n1');
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/series/s1/names/n1/show', { method: 'POST' });
    void competitionsApi.hideName('c1', 'n1', 'İtiraz etti');
    expect(coreFetch).toHaveBeenLastCalledWith('/v1/competitions/c1/results/names/n1/hide', {
      method: 'POST',
      body: '{"reason":"İtiraz etti"}',
    });
  });
});

describe('teams', () => {
  const sent = () => (coreFetch as jest.Mock).mock.calls.at(-1) as [string, RequestInit];

  it('makes, changes and imports them on the entrants’ addresses', () => {
    void competitionsApi.addTeam('c1', 'Kediler', ['t1', 't2']);
    expect(sent()).toEqual([
      '/v1/competitions/c1/entrants',
      { method: 'POST', body: '{"kind":"team","teamName":"Kediler","ticketIds":["t1","t2"]}' },
    ]);
    void competitionsApi.changeTeam('c1', 'n1', { removeTicketIds: ['t2'] });
    expect(sent()).toEqual([
      '/v1/competitions/c1/entrants/n1',
      { method: 'PATCH', body: '{"removeTicketIds":["t2"]}' },
    ]);
    void competitionsApi.importTeams('c1', 'Takım;E-posta', { dryRun: true });
    expect(sent()).toEqual([
      '/v1/competitions/c1/entrants/import?dryRun=true',
      { method: 'POST', body: '{"text":"Takım;E-posta"}' },
    ]);
    void competitionsApi.importTeams('c1', 'Takım;E-posta', { dryRun: false });
    expect(sent()[0]).toBe('/v1/competitions/c1/entrants/import');
  });

  it('hides one member’s name by their ticket', () => {
    void competitionsApi.hideName('c1', 'n1', 'İtiraz etti', 't2');
    expect(sent()[1].body).toBe('{"reason":"İtiraz etti","ticketId":"t2"}');
  });

  it('opens a competition of people unless it is said otherwise', () => {
    void competitionsApi.create('e1', { name: 'Hafta 1' });
    expect(sent()[1].body).toBe('{"entrantMode":"individual","name":"Hafta 1"}');
    void competitionsApi.create('e1', { name: 'Hafta 1', entrantMode: 'team', teamMin: 2 });
    expect(sent()[1].body).toBe('{"entrantMode":"team","name":"Hafta 1","teamMin":2}');
  });
});

describe('points typed in a box', () => {
  it.each([
    ['40,5', 40.5],
    ['40.5', 40.5],
    ['1250', 1250],
    ['1,250', 1.25],
    ['0.250', 0.25],
    ['1250.125', 1250.125],
    ['1.250,5', 1250.5],
    ['1.250.000', 1250000],
    [' -3,25 ', -3.25],
  ])('reads %s as %d', (text, points) => {
    expect(parsePoints(text)).toBe(points);
  });

  it('does not take 1.250 for 1,25: it asks which', () => {
    expect(parsePoints('1.250')).toBeNull();
    expect(pointsProblem('1.250')).toBe('Binlikse 1250, ondalıksa 1,250 yaz.');
    expect(parsePoints('40.125')).toBeNull();
    // Either answer is taken
    expect(parsePoints('40125')).toBe(40125);
    expect(parsePoints('40,125')).toBe(40.125);
  });

  it.each(['', 'on', '1,2345', '1,250.5', '1 250', '1.25.000', '1.250.00'])(
    'takes no "%s"',
    (text) => {
      expect(parsePoints(text)).toBeNull();
      expect(pointsProblem(text)).toBe('En çok üç ondalıklı bir sayı yaz.');
    },
  );

  it.each([40.5, 1250, 1250.5, 0.001, -3.25, 1_000_000_000])(
    'writes %d so that it reads back',
    (points) => {
      expect(parsePoints(pointsText(points))).toBe(points);
    },
  );

  it('writes the comma, and nothing for no score', () => {
    expect(pointsText(40.5)).toBe('40,5');
    expect(pointsText(1250)).toBe('1250');
    expect(pointsText(null)).toBe('');
  });
});
