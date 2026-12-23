import type { Strategy } from '@/lib/api/competition-questions';

/** `GET /v1/competition-strategies` as core answers it (docs/competitions.md). */
export const MANUAL: Strategy = {
  key: 'manual',
  title: 'Elle puan',
  presets: [],
  configSchema: {
    properties: {
      tieChain: {
        title: 'Eşitlik',
        type: 'array',
        items: { oneOf: [{ const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' }] },
      },
    },
  },
};

export const PROBLEMS: Strategy = {
  key: 'problems',
  title: 'Sorular',
  presets: [
    {
      key: 'fixed',
      title: 'Sabit puan',
      config: { preset: 'fixed', tieChain: ['last_accepted'] },
    },
    {
      key: 'icpc',
      title: 'ICPC',
      config: {
        preset: 'icpc',
        penaltyMinutes: 20,
        compileErrorPenalty: false,
        tieChain: ['penalty_time', 'last_accepted'],
      },
    },
  ],
  configSchema: {
    properties: {
      preset: {
        title: 'Puanlama kuralı',
        oneOf: [
          { const: 'fixed', title: 'Sabit puan' },
          { const: 'icpc', title: 'ICPC' },
        ],
      },
      penaltyMinutes: {
        title: 'Reddedilen deneme başına ceza (dakika)',
        description: 'Çözülen soruda, kabulden önceki her ret için ceza süresine eklenir.',
        type: 'integer',
        minimum: 0,
        maximum: 1000,
        default: 20,
      },
      compileErrorPenalty: {
        title: 'Derleme hatası ret sayılsın',
        type: 'boolean',
        default: false,
      },
      tieChain: {
        title: 'Eşitlik',
        description: 'Puanı eşit olanları sırasıyla bu kurallar ayırır.',
        type: 'array',
        items: {
          oneOf: [
            { const: 'penalty_time', title: 'Ceza süresi daha az olan önde' },
            { const: 'last_accepted', title: 'Son kabulü daha erken olan önde' },
            { const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' },
          ],
        },
      },
    },
    if: { properties: { preset: { const: 'fixed' } } },
    then: {
      properties: {
        penaltyMinutes: false,
        compileErrorPenalty: false,
        tieChain: { items: { enum: ['last_accepted', 'shared'] } },
      },
    },
  },
  itemSchema: { properties: { points: { title: 'Puan', type: 'number', default: 1 } } },
};
