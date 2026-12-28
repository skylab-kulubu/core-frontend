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

const POINTS = { points: { title: 'Puan', type: 'number', default: 1 } };
const SUBTASKS = { subtasks: { title: 'Alt görevlerin puanları', type: 'array', default: [100] } };

export const PROBLEMS: Strategy = {
  key: 'problems',
  title: 'Sorular',
  presets: [
    {
      key: 'fixed',
      title: 'Sabit puan',
      config: { preset: 'fixed', tieChain: ['last_accepted'] },
      itemSchema: { properties: POINTS },
      needsStart: false,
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
      itemSchema: { properties: {} },
      needsStart: true,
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
  itemSchema: { properties: { ...POINTS, ...SUBTASKS } },
};

const TIES = [
  { const: 'penalty_time', title: 'Ceza süresi daha az olan önde' },
  { const: 'last_accepted', title: 'Son kabulü daha erken olan önde' },
  { const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' },
];
const RULES: { key: string; title: string; config: Record<string, unknown>; ties?: string[] }[] = [
  {
    key: 'fixed',
    title: 'Sabit puan',
    config: { preset: 'fixed', tieChain: ['last_accepted'] },
    ties: ['last_accepted', 'shared'],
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
    ties: ['penalty_time', 'last_accepted', 'shared'],
  },
  {
    key: 'atcoder',
    title: 'AtCoder',
    config: {
      preset: 'atcoder',
      penaltyMinutes: 5,
      compileErrorPenalty: false,
      tieChain: ['penalty_time'],
    },
    ties: ['penalty_time', 'last_accepted', 'shared'],
  },
  {
    key: 'decay',
    title: 'Azalan puan (Codeforces)',
    config: {
      preset: 'decay',
      attemptPenalty: 50,
      minimumPercent: 30,
      durationMinutes: 120,
      compileErrorPenalty: false,
      tieChain: ['shared'],
    },
    ties: ['last_accepted', 'shared'],
  },
  { key: 'ioi', title: 'IOI (alt görevli)', config: { preset: 'ioi' } },
];
const SETTINGS = {
  penaltyMinutes: {
    title: 'Reddedilen deneme başına ceza (dakika)',
    type: 'integer',
    minimum: 0,
    maximum: 1000,
  },
  attemptPenalty: {
    title: 'Reddedilen deneme başına düşen puan',
    type: 'number',
    minimum: 0,
    maximum: 1_000_000_000,
  },
  minimumPercent: {
    title: 'En az kalan puan (yüzde)',
    type: 'integer',
    minimum: 0,
    maximum: 100,
  },
  durationMinutes: {
    title: 'Yarışmanın süresi (dakika)',
    type: 'integer',
    minimum: 1,
    maximum: 20160,
  },
  compileErrorPenalty: { title: 'Derleme hatası ret sayılsın', type: 'boolean' },
  tieChain: { title: 'Eşitlik', type: 'array', items: { oneOf: TIES } },
};

/** `PROBLEMS` from a core with every rule set: each says by itself which settings it takes. */
export const ALL_RULES: Strategy = {
  ...PROBLEMS,
  presets: RULES.map(({ key, title, config }) => ({
    key,
    title,
    config,
    itemSchema: { properties: key === 'icpc' ? {} : key === 'ioi' ? SUBTASKS : POINTS },
    needsStart: ['icpc', 'atcoder', 'decay'].includes(key),
  })),
  configSchema: {
    properties: {
      preset: {
        title: 'Puanlama kuralı',
        oneOf: RULES.map(({ key, title }) => ({ const: key, title })),
      },
      ...SETTINGS,
    },
    allOf: RULES.map(({ key, config, ties }) => ({
      if: { properties: { preset: { const: key } } },
      then: {
        properties: Object.fromEntries(
          Object.keys(SETTINGS).map((name) => [
            name,
            name in config
              ? {
                  default: config[name],
                  ...(name === 'tieChain' ? { items: { enum: ties } } : {}),
                }
              : false,
          ]),
        ),
      },
    })),
  },
};

const RUBRIC_PRESETS: { key: string; title: string; config: Record<string, unknown> }[] = [
  {
    key: 'devpost',
    title: 'Devpost (1–5, eşit ağırlık)',
    config: {
      preset: 'devpost',
      aggregate: 'mean',
      normalization: 'none',
      minJudges: 1,
      tieChain: ['higher_item'],
    },
  },
  {
    key: 'weighted',
    title: 'Ağırlıklı kriterler',
    config: {
      preset: 'weighted',
      aggregate: 'mean',
      normalization: 'none',
      minJudges: 1,
      tieChain: ['higher_item'],
    },
  },
  {
    key: 'mlh-stack',
    title: 'En iyileri seçme (MLH)',
    config: { preset: 'mlh-stack', picks: 3, minJudges: 1, tieChain: ['shared'] },
  },
];
const CRITERION = {
  weight: { title: 'Ağırlık', type: 'number', maximum: 1000, default: 1 },
  scale: { title: 'Puan aralığı', type: 'array', default: [1, 10] },
};
const RUBRIC_SETTINGS = {
  picks: {
    title: 'Her jürinin seçtiği',
    description:
      'Jüri gördüklerinin en iyilerini bu kadar kişiye kadar sıralar. 3 ise sırasıyla 3, 2 ve 1 puan verir.',
    type: 'integer',
    minimum: 1,
    maximum: 10,
  },
  aggregate: {
    title: 'Kriterin puanı',
    description:
      'Bir kriterde jürilerin puanları böyle birleştirilir. Uçları atılmış ortalama, üç jüriden itibaren en yüksek ve en düşük birer puanı atar.',
    oneOf: [
      { const: 'mean', title: 'Ortalama' },
      { const: 'median', title: 'Ortanca' },
      { const: 'trimmed_mean', title: 'Uçları atılmış ortalama' },
    ],
  },
  normalization: {
    title: 'Jüri farkını dengeleme',
    description:
      'Sert ve yumuşak jürileri dengeler: her jürinin bir kriterdeki puanları, kendi verdiği puanlara göre yeniden ölçeklenir.',
    oneOf: [
      { const: 'none', title: 'Yok' },
      { const: 'zscore', title: 'Ortalamasına uzaklığı (z-puanı)' },
      { const: 'minmax', title: 'En düşüğü 0, en yükseği 1' },
    ],
  },
  minJudges: {
    title: 'En az jüri',
    description: 'Daha azının puanladığı yarışmacı eksik puanlanmış görünür.',
    type: 'integer',
    minimum: 1,
    maximum: 100,
  },
  tieChain: {
    title: 'Eşitlik',
    description: 'Puanı eşit olanları sırasıyla bu kurallar ayırır.',
    type: 'array',
    items: {
      oneOf: [
        {
          const: 'higher_item',
          title: 'İlk kriterde önde olan önde, eşitse sonraki kritere bakılır',
        },
        { const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' },
      ],
    },
  },
};

/** What judges score by; core sends it while judging is on (docs/competition-judging.md). */
export const RUBRIC: Strategy = {
  key: 'rubric',
  title: 'Jüri puanı',
  presets: RUBRIC_PRESETS.map((one) => ({
    ...one,
    itemSchema: { properties: one.key === 'weighted' ? CRITERION : {} },
    needsStart: false,
  })),
  configSchema: {
    properties: {
      preset: {
        title: 'Puanlama kuralı',
        oneOf: RUBRIC_PRESETS.map(({ key, title }) => ({ const: key, title })),
      },
      ...RUBRIC_SETTINGS,
    },
    allOf: RUBRIC_PRESETS.map(({ key, config }) => ({
      if: { properties: { preset: { const: key } } },
      then: {
        properties: Object.fromEntries(
          Object.keys(RUBRIC_SETTINGS).map((name) => [
            name,
            !(name in config)
              ? false
              : name === 'tieChain'
                ? {
                    default: config[name],
                    items: { enum: key === 'mlh-stack' ? ['shared'] : ['higher_item', 'shared'] },
                  }
                : { default: config[name] },
          ]),
        ),
      },
    })),
  },
  itemSchema: { properties: CRITERION },
};

const TASK = {
  value: { title: 'Değer' },
  maxAttempts: { title: 'Deneme hakkı', type: 'integer', minimum: 0, maximum: 1000, default: 0 },
};
const ctf = (preset: string) => ({
  preset,
  firstBloodBonus: 0,
  wrongPerMinute: 10,
  tieChain: ['last_accepted'],
});

/** Tasks solved by their flag; core sends it while they are on (docs/competition-flags.md). */
export const CTF: Strategy = {
  key: 'ctf',
  title: 'CTF görevleri',
  presets: [
    {
      key: 'ctfd-static',
      title: 'Sabit değerli görevler (CTFd)',
      config: ctf('ctfd-static'),
      itemSchema: { properties: TASK },
      needsStart: false,
    },
    {
      key: 'ctfd-dynamic',
      title: 'Çözüldükçe değeri düşen görevler (CTFd)',
      config: ctf('ctfd-dynamic'),
      itemSchema: { properties: TASK },
      needsStart: false,
    },
  ],
  configSchema: {
    properties: {
      preset: {
        title: 'Puanlama kuralı',
        oneOf: [
          { const: 'ctfd-static', title: 'Sabit değerli görevler (CTFd)' },
          { const: 'ctfd-dynamic', title: 'Çözüldükçe değeri düşen görevler (CTFd)' },
        ],
      },
      firstBloodBonus: {
        title: 'İlk çözene ek puan',
        description: 'Her görevi ilk çözen, görevin değerine ek olarak bunu alır.',
        type: 'integer',
        minimum: 0,
        maximum: 1_000_000,
      },
      wrongPerMinute: {
        title: 'Bir dakikada yanlış deneme',
        description:
          'Bir yarışmacı, takımsa bütün takım, bir dakikada en çok bu kadar yanlış bayrak dener.',
        type: 'integer',
        minimum: 1,
        maximum: 60,
      },
      tieChain: {
        title: 'Eşitlik',
        type: 'array',
        items: {
          oneOf: [
            { const: 'last_accepted', title: 'Son çözümü daha erken olan önde' },
            { const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' },
          ],
        },
      },
    },
  },
  itemSchema: { properties: TASK },
};

/** Files of predictions; core sends it while they are on (docs/competition-predictions.md). */
export const METRIC: Strategy = {
  key: 'metric',
  title: 'Tahmin dosyası',
  presets: [
    {
      key: 'kaggle',
      title: 'Kaggle tarzı (genel ve gizli puan)',
      config: {
        preset: 'kaggle',
        metric: 'accuracy',
        publicFraction: 0.3,
        dailyLimit: 5,
        finalSelections: 2,
        maxFileMib: 10,
        tieChain: ['earlier_prediction'],
      },
    },
  ],
  configSchema: {
    properties: {
      preset: {
        title: 'Hazır ayar',
        oneOf: [{ const: 'kaggle', title: 'Kaggle tarzı (genel ve gizli puan)' }],
      },
      metric: {
        title: 'Ölçüt',
        description:
          'Doğruluk ve F1 100 üzerindendir. Hata ölçütlerinde puan hatanın eksi işaretlisidir, yüksek olan her zaman daha iyidir.',
        oneOf: [
          { const: 'accuracy', title: 'Doğruluk' },
          { const: 'f1_macro', title: 'F1 (sınıfların ortalaması)' },
          { const: 'rmse', title: 'RMSE (kare hatanın karekökü)' },
          { const: 'mae', title: 'MAE (ortalama mutlak hata)' },
        ],
      },
      publicFraction: {
        title: 'Genel puanın payı',
        description:
          'Cevap anahtarındaki satırların bu kadarı yarışma sürerken görünen puanı verir, kalanı sonucu.',
        type: 'number',
        exclusiveMinimum: 0,
        exclusiveMaximum: 1,
      },
      dailyLimit: {
        title: 'Günlük gönderim',
        description: 'Bir yarışmacının, takımsa bütün takımın, bir günde gönderebileceği dosya.',
        type: 'integer',
        minimum: 1,
        maximum: 100,
      },
      finalSelections: {
        title: 'Sonuç için seçilen',
        description: 'Yarışmacı sonuç için en çok bu kadar gönderimini seçer.',
        type: 'integer',
        minimum: 1,
        maximum: 10,
      },
      maxFileMib: {
        title: 'Dosyanın en büyüğü (MiB)',
        type: 'integer',
        minimum: 1,
        maximum: 10,
      },
      tieChain: {
        title: 'Eşitlik',
        type: 'array',
        items: {
          oneOf: [
            { const: 'earlier_prediction', title: 'Sayılan gönderimini önce yapan önde' },
            { const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' },
          ],
        },
      },
    },
  },
};
