import { APP_ALL, TEAM_ALL, VIEWER_ALL } from './stand-in';

/**
 * A club's records with names of the length real ones have, for the pages that draw a list
 * (list-widths.spec.ts). Read as an ADMIN who also leads AIRLAB.
 */
const id = (group: string, n = 1) =>
  `${group.padEnd(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const TEAM = id('7d1c0a52');
export const EVENT = id('e1000000');
export const SEASON = id('5e5e5e5e');
export const MEETING = id('9f000000');
export const TASK = id('7a000000');
export const REPORT = id('4f000000');
export const PERSON = id('aa000000', 2);
export const ADMIN = {
  id: id('aa000000', 1),
  first: 'Yasemin Naz',
  last: 'Kurulbaşkanoğlu',
  groups: ['/ADMIN', '/UYELER/ARGE/AIRLAB/LIDERLER'],
};

const NOW = Date.now();
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

const airlab = {
  id: TEAM,
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ ve Robotik Laboratuvarı' },
};
const cv = {
  id: id('1a2b3c4d'),
  code: 'CV',
  path: '/UYELER/ARGE/AIRLAB/CV',
  displayName: { tr: 'Bilgisayarlı Görü' },
};

const NAMES = [
  ['Ada Defne', 'Örneksoyadoğlu'],
  ['Mehmet Emre', 'Karadenizlioğlu'],
  ['Zeynep Sude', 'Yıldırımoğulları'],
  ['Ege', 'Kurt'],
] as const;
const people = NAMES.map(([firstName, lastName], i) => ({
  id: id('aa000000', i + 2),
  email: `${['ada.defne.orneksoyadoglu', 'mehmet.emre.karadenizlioglu', 'zeynep.sude', 'ege.kurt'][i]}@example.com`,
  firstName,
  lastName,
  skyNumber: `SKY-2026-00${i + 41}`,
  status: 'active',
  createdAt: at(-40),
  sourceGroupId: i % 2 ? cv.id : TEAM,
  sourceGroupPath: i % 2 ? cv.path : airlab.path,
}));

const event = (n: number, name: string, status = 'published') => ({
  id: id('e1000000', n),
  name,
  description: '',
  location: 'Davutpaşa Kampüsü, Tarihi Hamam',
  ownerTeam: 'AIRLAB',
  status,
  active: true,
  capacity: 240,
  ranked: false,
  seasonId: SEASON,
  startDate: at(20),
  endDate: at(21),
  createdAt: at(-30),
  updatedAt: at(-1),
  viewer: { via: 'privileged', can: VIEWER_ALL },
});
const events = [
  event(1, 'Yapay Zekâ ve Büyük Dil Modelleri Atölyesi'),
  event(2, 'Robot Yarışması Ön Eleme Günü', 'draft'),
  event(3, 'Tanışma Toplantısı'),
];

const day = {
  id: id('d1000000'),
  eventId: EVENT,
  name: '1. gün',
  startDate: at(20),
  endDate: at(20),
};
const session = {
  id: id('d2000000'),
  eventDayId: day.id,
  title: 'Açılış konuşması',
  speakerName: 'Ada Örnek',
  startTime: at(20),
  endTime: at(20.1),
  orderIndex: 0,
  sessionType: 'talk',
};
const tickets = people.map((owner, i) => ({
  id: id('d3000000', i + 1),
  eventId: EVENT,
  ticketType: i === 3 ? 'GUEST' : 'REGISTERED',
  ownerId: owner.id,
  owner,
  sent: i !== 1,
  status: 'active',
  code: `SKY-${i}4KD-92QF`,
  checkIns: [],
  createdAt: at(-3 - i),
  updatedAt: at(-2),
  event: { id: EVENT, name: events[0].name, startDate: events[0].startDate },
}));

const layout = {
  width: 1123,
  height: 794,
  orientation: 'landscape',
  backgroundColor: '#ffffff',
  elements: [],
};
const template = {
  id: id('ce000000'),
  name: 'Katılım belgesi, koyu mor zemin',
  ownerTeam: 'AIRLAB',
  sourceKind: 'sky',
  sourceRef: '',
  sourceEditUrl: '',
  draftLayout: layout,
  system: false,
  createdAt: at(-90),
  updatedAt: at(-9),
  publishedVersion: {
    id: id('ce100000'),
    templateId: id('ce000000'),
    version: 3,
    layout,
    checksum: 'x',
    publishedAt: at(-9),
  },
};
const resolution = { template, version: template.publishedVersion, source: 'ownerTeam' };

const meeting = (n: number, title: string, days: number, over: object = {}) => ({
  id: id('9f000000', n),
  teamId: TEAM,
  seriesId: null,
  seasonId: SEASON,
  title,
  startsAt: at(days),
  endsAt: at(days + 0.0625),
  durationMinutes: 90,
  location: 'Elektrik Elektronik Fakültesi B-201',
  onlineUrl: '',
  agenda: '',
  status: 'scheduled',
  lateAfterMinutes: 10,
  leadersIncluded: true,
  detached: false,
  scope: [],
  can: { manage: true, self: true },
  mine: null,
  ...over,
});
const meetings = [
  meeting(1, 'Haftalık değerlendirme toplantısı', 0, { status: 'open', openedAt: at(0) }),
  meeting(2, 'Bilgisayarlı görü makale okuma grubu', 2, { scope: [cv.id] }),
  meeting(3, 'Dönem projesi planlama', 9, { status: 'cancelled', cancelledAt: at(-1) }),
];

const counts = {
  assigned: 5,
  missing: 3,
  submitted: 6,
  late: 1,
  returned: 1,
  accepted: 4,
  excused: 0,
  outOfScope: 0,
  total: 20,
};
const task = (n: number, title: string, over: object = {}) => ({
  id: id('7a000000', n),
  teamId: TEAM,
  seasonId: SEASON,
  title,
  description: '',
  dueAt: at(4),
  closeAt: null,
  submissionType: 'file',
  maxScore: 100,
  leadersIncluded: false,
  status: 'published',
  publishedAt: at(-3),
  scope: [],
  people: [],
  createdBy: ADMIN.id,
  createdAt: at(-3),
  updatedAt: at(-3),
  can: { manage: true, review: true, self: false, readAssignments: true },
  counts,
  mine: null,
  ...over,
});
const tasks = [
  task(1, 'Hafta 9: CNN ile görüntü sınıflandırma raporu'),
  task(2, 'Hafta 10: RNN ile duygu analizi', { scope: [cv.id] }),
  task(3, 'Hafta 11: Transformer', { status: 'draft', publishedAt: null }),
];
const assignments = people.map((person, i) => ({
  id: id('7b000000', i + 1),
  taskId: TASK,
  userId: person.id,
  status: i ? 'submitted' : 'assigned',
  state: ['missing', 'late', 'submitted', 'accepted'][i],
  dueAt: at(-1),
  extendedDueAt: null,
  closeAt: null,
  outOfScope: false,
  submittedAt: i ? at(-2) : null,
  late: i === 1,
  versions: i ? 1 : 0,
  score: i === 3 ? 90 : null,
  reviewedBy: null,
  reviewedAt: null,
  createdAt: at(-9),
  updatedAt: at(-2),
  firstName: person.firstName,
  lastName: person.lastName,
  erased: false,
  canReview: true,
}));

const poll = (n: number, title: string, status: string) => ({
  id: id('90110000', n),
  teamId: TEAM,
  seasonId: SEASON,
  title,
  description: '',
  kind: 'single',
  weights: null,
  membersMayAdd: false,
  resultVisibility: 'live',
  status,
  closesAt: at(5),
  closedAt: status === 'closed' ? at(-1) : null,
  outcome: '',
  scope: [],
  resultsVisible: true,
  voters: 14,
  can: { manage: true, vote: true, addOption: true },
  options: [
    {
      id: id('90120000', n),
      title: 'Drone ile nesne takibi',
      description: '',
      link: '',
      proposedBy: null,
      mine: null,
      result: { support: 9, neutral: 0, against: 0, score: 9 },
      taskId: null,
    },
  ],
});

const newsItem = (n: number, title: string, pendingState: string) => ({
  id: id('4e000000', n),
  kind: n === 2 ? 'announcement' : 'news',
  ownerTeamId: TEAM,
  ownerTeam: { id: TEAM, code: 'AIRLAB', name: airlab.displayName.tr },
  slug: null,
  state: 'draft',
  pendingState,
  title,
  surfaces: ['ana-site'],
  publishAt: null,
  createdBy: PERSON,
  createdAt: at(-6),
  updatedAt: at(-1),
  revision: 2,
  live: false,
  can: {},
  pending: {
    id: id('4e100000', n),
    number: 2,
    state: pendingState,
    title,
    surfaces: ['ana-site'],
    submittedBy: PERSON,
    submittedAt: at(-1),
  },
});
const news = {
  items: [
    newsItem(1, 'AIRLAB, Teknofest finalinde birinci oldu', 'in_review'),
    newsItem(2, 'Güz dönemi üye kayıtları açıldı', 'leader_review'),
  ],
  nextCursor: null,
  people: Object.fromEntries(
    people.map((p) => [p.id, { firstName: p.firstName, lastName: p.lastName }]),
  ),
};

const ARTLAB_SITE = { key: 'artlab', name: 'ARTLAB' };
const siteItem = (n: number, title: string, over: object) => ({
  newsId: id('4e000000', n),
  kind: 'haber',
  title,
  ownerTeam: { id: TEAM, code: 'AIRLAB', displayName: airlab.displayName },
  live: true,
  publishedAt: at(-3),
  ...over,
});
const onSite = [
  siteItem(1, 'AIRLAB, Teknofest finalinde birinci oldu', { pinnedUntil: at(9) }),
  siteItem(2, 'Güz dönemi üye kayıtları açıldı', { live: false, scheduledAt: at(4) }),
];

const app = {
  clientId: 'skynotify',
  name: 'SkyNotify bildirim merkezi',
  assignmentRequired: true,
  roles: ['suppressions:manage', 'templates:write'],
  suggestedRoles: [],
  groups: 4,
  users: 2,
};
const actor = { id: PERSON, name: 'Mehmet Emre Karadenizlioğlu' };

const reviewCounts = {
  keep: 9,
  remove: 2,
  undecided: 7,
  gone: 0,
  removed: 0,
  skipped: 0,
  failed: 0,
};
const reviewTarget = {
  ...reviewCounts,
  scope: 'team_member',
  groupId: TEAM,
  groupPath: airlab.path,
  pending: 7,
};

const audit = (n: number, action: string) => ({
  id: id('a0d17000', n),
  occurredAt: at(-n),
  action,
  outcome: 'ok',
  actor: { id: PERSON, displayName: actor.name, basis: 'privileged' },
  target: { id: people[2].id, displayName: 'Zeynep Sude Yıldırımoğulları' },
  group: { id: TEAM, path: airlab.path, currentPath: airlab.path },
  before: null,
  after: null,
});

const groups = [
  {
    id: TEAM,
    name: 'AIRLAB',
    path: airlab.path,
    attributes: { display_name_tr: airlab.displayName.tr },
  },
  { id: cv.id, name: 'CV', path: cv.path, attributes: { display_name_tr: cv.displayName.tr } },
  { id: id('1a000000'), name: 'ARGE', path: '/UYELER/ARGE' },
  { id: id('1b000000'), name: 'YK', path: '/UYELER/YK' },
];

export const READS: Record<string, unknown> = {
  '/v1/users/me': {},
  '/v1/users/me/shell': { products: [] },
  '/v1/users/me/capabilities': {
    can: {
      ...APP_ALL,
      'problemReport.read': true,
      'problemReport.manage': true,
      'membership.read': true,
      'membership.record': true,
      'membership.manage': true,
    },
    permissions: ['audit:read'],
    teams: [{ team: 'AIRLAB', levels: ['LEADER'], can: TEAM_ALL }],
    otherTeams: { can: TEAM_ALL },
    noOwnerTeam: { can: TEAM_ALL },
    managedTeams: [airlab],
    expiredManagementMemberships: [],
    workspace: { mode: 'on', teams: [{ ...airlab, role: 'leader' }], clubOverview: false },
    pendingAccessRequests: 2,
    accessReview: { id: id('4e410000'), closesAt: at(9), pendingItems: 7 },
    features: { accessReviews: true },
    news: {
      mode: 'on',
      writableTeams: [airlab],
      reviewTeams: [airlab],
      canApprove: true,
      canManage: true,
      canReadAll: true,
      surfaces: [{ key: 'ana-site', name: 'Ana site' }],
      requestableSurfaces: [],
      sites: [ARTLAB_SITE],
    },
  },
  '/v1/users/me/managed-groups': [
    {
      ...airlab,
      memberCount: 21,
      leaderCount: 2,
      can: { 'group.read': true, 'members.write': true, 'leaders.write': true },
      children: [],
    },
  ],
  '/v1/teams': [airlab],
  '/v1/owner-teams': [airlab],
  '/v1/events': events,
  [`/v1/events/${EVENT}`]: events[0],
  [`/v1/events/${EVENT}/days`]: [day],
  [`/v1/event-days/${day.id}/sessions`]: [session],
  [`/v1/events/${EVENT}/tickets`]: (query: URLSearchParams) => (query.get('status') ? [] : tickets),
  [`/v1/events/${EVENT}/door-staff/stats`]: { scope: 'all', staff: [], others: null },
  [`/v1/events/${EVENT}/entries/summary`]: {
    days: [
      {
        date: at(-1).slice(0, 10),
        eventDayId: day.id,
        total: 84,
        bySource: { scan: 60, desk: 14, attendance: 8, walk_in: 2 },
      },
    ],
  },
  [`/v1/events/${EVENT}/entries`]: people.map((p, i) => ({
    id: id('e2000000', i + 1),
    kind: 'entry',
    entryDate: at(-1).slice(0, 10),
    eventDayId: day.id,
    source: 'scan',
    name: `${p.firstName} ${p.lastName}`,
    createdAt: at(-1),
  })),
  [`/v1/events/${EVENT}/certificate-rule`]: {
    rule: 'once',
    minCount: null,
    effectiveMin: 1,
    countedTotal: 1,
    sessions: [],
  },
  [`/v1/events/${EVENT}/certificate-template`]: { resolution, eventTemplate: null, choices: [] },
  [`/v1/events/${EVENT}/certificates/template`]: resolution,
  [`/v1/events/${EVENT}/certificates/summary`]: {
    eventId: EVENT,
    attendanceFinalizedAt: at(-1),
    eligibleCount: 3,
    issuedCount: 3,
    revokedCount: 0,
    queuedCount: 0,
    failedCount: 0,
    resolution,
    countedTotal: 1,
    effectiveMin: 1,
    belowCount: 1,
  },
  [`/v1/events/${EVENT}/certificates/attendance`]: {
    countedTotal: 1,
    effectiveMin: 1,
    rule: 'once',
    required: [],
    rows: tickets.map((t, i) => ({
      ticketId: t.id,
      name: `${t.owner.firstName} ${t.owner.lastName}`,
      ticketType: t.ticketType,
      attended: i ? 1 : 0,
      missingRequired: [],
      status: i ? 'issued' : 'below',
      certificate: i ? { serial: `SKY-2026-00${i}7K4`, issuedAt: at(-1) } : null,
    })),
  },
  [`/v1/events/${EVENT}/certificates`]: tickets.map((t, i) => ({
    id: id('ce200000', i + 1),
    eventId: EVENT,
    ticketId: t.id,
    serial: `SKY-2026-00${i}7K4`,
    recipientName: `${t.owner.firstName} ${t.owner.lastName}`,
    recipientEmail: t.owner.email,
    eventName: events[0].name,
    ownerTeam: 'AIRLAB',
    verifyUrl: 'https://example.com/x',
    templateSource: 'ownerTeam',
    issuedAt: at(-1),
    mail: { status: 'sent', attempts: 1, sentAt: at(-1), updatedAt: at(-1) },
  })),
  '/v1/seasons': [
    {
      id: SEASON,
      name: '2026-2027 Güz ve Bahar',
      startDate: at(-90),
      endDate: at(200),
      active: true,
      createdAt: at(-90),
      updatedAt: at(-90),
    },
    {
      id: id('5e5e5e5e', 2),
      name: '2025-2026',
      startDate: at(-460),
      endDate: at(-120),
      active: false,
      createdAt: at(-460),
      updatedAt: at(-120),
    },
  ],
  [`/v1/seasons/${SEASON}`]: {
    id: SEASON,
    name: '2026-2027 Güz ve Bahar',
    startDate: at(-90),
    endDate: at(200),
    active: true,
    createdAt: at(-90),
    updatedAt: at(-90),
  },
  [`/v1/seasons/${SEASON}/events`]: events,
  '/v1/users/directory': { items: people, total: people.length, page: 1, size: 50 },
  '/v1/users': people,
  [`/v1/users/${PERSON}`]: {
    ...people[0],
    groups: [{ id: TEAM, name: 'AIRLAB', path: airlab.path }],
    inheritedRoles: [],
    extraRoles: [],
  },
  '/v1/team-audit-records': {
    items: [audit(1, 'member.add'), audit(2, 'leader.add'), audit(3, 'member.remove')],
    next: null,
  },
  '/v1/groups': groups,
  [`/v1/groups/${TEAM}`]: groups[0],
  // One of them has not paid this year
  [`/v1/groups/${TEAM}/members`]: people.map((p, i) => ({ ...p, yearMember: i !== 1 })),
  [`/v1/groups/${TEAM}/leaders`]: [{ ...people[1], kind: 'LIDERLER', groupId: TEAM }],
  [`/v1/groups/${TEAM}/client-roles`]: [
    { clientId: 'skynotify', role: 'suppressions:manage' },
    { clientId: 'core', role: 'certificateTemplate:manage' },
  ],
  '/v1/client-roles': [{ clientId: 'skynotify', role: 'suppressions:manage' }],
  [`/v1/groups/${TEAM}/invitations`]: ['pending', 'accepted'].map((status, i) => ({
    id: id('14000000', i + 1),
    email: 'm***@example.com',
    status,
    inviterName: actor.name,
    createdAt: at(-2),
    expiresAt: at(12),
    mail: 'sent',
    canResend: true,
  })),
  '/v1/access-requests': people.slice(0, 2).map((p, i) => ({
    id: id('a4000000', i + 1),
    groupId: TEAM,
    teamName: `AIRLAB · ${airlab.displayName.tr}`,
    requester: { name: `${p.firstName} ${p.lastName}`, email: 'a***@example.com', ytuLinked: !i },
    justification: 'Geçen dönem atölyelere katıldım, görüntü işleme üzerine çalışmak istiyorum.',
    createdAt: at(-2),
    expiresAt: at(12),
    canDecide: true,
  })),
  '/v1/access-reviews': [
    {
      id: id('4e410000'),
      kind: 'yearly',
      status: 'open',
      scopes: ['team_member'],
      dryRun: false,
      opensAt: at(-5),
      closesAt: at(9),
      openedAt: at(-5),
      closedAt: null,
      counts: reviewCounts,
      pending: 7,
      targets: [
        reviewTarget,
        { ...reviewTarget, groupId: cv.id, groupPath: cv.path },
        {
          ...reviewTarget,
          scope: 'app_assignment',
          groupId: undefined,
          groupPath: undefined,
          clientId: app.clientId,
          appName: app.name,
        },
      ],
      missingApps: [],
      summary: null,
    },
  ],
  [`/v1/access-reviews/${id('4e410000')}/items`]: {
    items: people.map((p, i) => ({
      id: id('4e420000', i + 1),
      scope: 'team_member',
      groupId: TEAM,
      groupPath: airlab.path,
      userId: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      email: 'a***@example.com',
      ytuLinked: true,
      since: at(-200),
      decision: i ? null : 'keep',
      decidedBy: i ? null : actor,
      decidedAt: i ? null : at(-1),
      canDecide: true,
      self: false,
      gone: false,
      outcome: null,
    })),
    nextCursor: null,
  },
  '/v1/apps': [app, { ...app, clientId: 'forms', name: 'SkyForms', assignmentRequired: false }],
  [`/v1/apps/${app.clientId}/assignments`]: {
    app,
    auditVisible: true,
    assignments: [
      {
        type: 'group',
        id: TEAM,
        role: app.roles[0],
        area: 'panel',
        path: airlab.path,
        name: airlab.displayName.tr,
        inheritsTo: 3,
        members: 21,
        assignedBy: actor,
        assignedAt: at(-20),
      },
      {
        type: 'user',
        id: PERSON,
        role: app.roles[1],
        area: 'panel',
        name: 'Ada Defne Örneksoyadoğlu',
        email: 'a***@example.com',
        inheritsTo: 0,
        members: 1,
        assignedBy: actor,
        assignedAt: at(-20),
      },
    ],
  },
  [`/v1/apps/${app.clientId}/audit`]: [
    {
      id: 'x1',
      occurredAt: at(-20),
      action: 'app.assign',
      outcome: 'ok',
      actor,
      type: 'group',
      targetId: TEAM,
      path: airlab.path,
      name: airlab.displayName.tr,
      role: app.roles[0],
    },
  ],
  '/v1/certificate-templates': [template],
  '/v1/certificate-template-bindings': [
    {
      id: id('ce300000'),
      scope: 'ownerTeam',
      scopeKey: 'AIRLAB',
      templateId: template.id,
      updatedAt: at(-8),
    },
  ],
  '/v1/certificate-fonts': [
    {
      id: id('f0000000'),
      ownerTeam: 'AIRLAB',
      family: 'Space Grotesk Variable',
      weight: 700,
      style: 'normal',
      mediaId: id('f1000000'),
      missingTurkish: 'ğş',
      uploadedBy: PERSON,
      createdAt: at(-30),
    },
  ],
  '/v1/problem-reports': {
    items: [
      'Etkinlik takvimini açınca uygulama kapanıyor, yeniden açınca da aynı sayfaya dönüp kapanıyor.',
      'Yoklama kodunu girerken klavye kod alanının üstünü kapatıyor.',
      'Bilet ekranı karanlık temada okunmuyor.',
    ].map((preview, i) => ({
      id: id('4f000000', i + 1),
      app: 'skyapp',
      kind: ['bug', 'suggestion', 'other'][i],
      preview,
      appVersion: `2.${4 - i}.1`,
      platform: i ? 'android' : 'ios',
      status: 'open',
      createdAt: at(-i - 1),
    })),
    nextCursor: '',
  },
  [`/v1/problem-reports/${REPORT}`]: {
    id: REPORT,
    app: 'skyapp',
    kind: 'bug',
    description: 'Etkinlik takvimini açınca uygulama kapanıyor.',
    context: {
      appVersion: '2.4.1',
      platform: 'ios',
      osVersion: '19.1',
      device: 'iPhone 15',
      locale: 'tr-TR',
      screen: 'takvim',
    },
    status: 'open',
    answer: null,
    createdAt: at(-1),
    updatedAt: at(-1),
    reporter: { id: PERSON, displayName: 'Deniz Örnek' },
  },
  '/v1/map-regions': [
    {
      id: id('3a000000'),
      name: 'Davutpaşa Kampüsü ve çevresi',
      bbox: [28.8, 41, 28.95, 41.1],
      maxZoom: 15,
      status: 'ready',
      sizeBytes: 48_200_000,
      url: 'https://example.com/a.pmtiles',
      createdAt: at(-9),
      readyAt: at(-9),
    },
    {
      id: id('3a000000', 2),
      name: 'Yıldız Yerleşkesi',
      bbox: [29, 41, 29.1, 41.1],
      maxZoom: 15,
      status: 'failed',
      errorCode: 'extract_failed',
      createdAt: at(-9),
    },
  ],
  '/v1/urls/all': [
    {
      id: id('0a000000'),
      alias: 'yapay-zeka-atolyesi-2026',
      url: 'https://example.com/etkinlikler/yapay-zeka-ve-buyuk-dil-modelleri-atolyesi',
      clickCount: 1284,
      createdBy: PERSON,
      createdAt: at(-14),
      updatedAt: at(-14),
    },
    {
      id: id('0a000000', 2),
      alias: 'uye-ol',
      url: 'https://example.com/form/uyelik',
      clickCount: 96,
      createdBy: PERSON,
      formId: id('0b000000'),
      label: 'Üyelik başvuru formu',
      createdAt: at(-3),
      updatedAt: at(-3),
    },
  ],
  '/v1/news': news,
  '/v1/news/surfaces': { items: [{ key: 'ana-site', name: 'Ana site' }] },
  '/v1/news/featured': { limit: 5, items: [] },
  '/v1/news/surface-requests': {
    items: [
      {
        ...onSite[0],
        versionId: id('4e100000', 1),
        versionNumber: 1,
        site: ARTLAB_SITE,
        state: 'waiting',
        askedAt: at(-1),
        onSite: false,
        canAnswer: true,
      },
    ],
    people: {},
  },
  '/v1/news/sites/artlab': {
    site: ARTLAB_SITE,
    items: onSite,
    pinned: { limit: 3, items: [{ id: onSite[0].newsId }] },
    canManage: true,
    nextCursor: null,
  },
  [`/v1/workspaces/${TEAM}`]: {
    team: airlab,
    role: 'leader',
    can: { read: true, manage: true, manageSome: true },
    subTeams: [{ ...cv, canManage: true }],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  },
  [`/v1/workspaces/${TEAM}/meetings`]: meetings,
  [`/v1/workspaces/${TEAM}/meetings/${MEETING}`]: meetings[0],
  [`/v1/workspaces/${TEAM}/meetings/${MEETING}/attendance`]: {
    counts: { present: 2, late: 1, excused: 0, absent: 0, pending: 1, notices: 0 },
    rows: people.map((p, i) => ({
      userId: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      erased: false,
      notice: null,
      status: ['present', 'late', 'present', 'pending'][i],
      ...(i < 3 ? { source: i ? 'qr' : 'code', markedAt: at(0) } : {}),
    })),
  },
  [`/v1/workspaces/${TEAM}/meetings/${MEETING}/code`]: {
    code: '482913',
    meetingId: MEETING,
    slotSeconds: 3600,
    validUntil: at(1),
    secondsLeft: 3600,
  },
  [`/v1/workspaces/${TEAM}/minutes`]: meetings.map((m) => ({
    meetingId: m.id,
    title: m.title,
    startsAt: m.startsAt,
    seasonId: SEASON,
    scope: [],
    state: 'published',
    publishedAt: at(0),
    excerpt: 'Dönem projesi drone ile yapılacak.',
  })),
  [`/v1/workspaces/${TEAM}/tasks`]: tasks,
  [`/v1/workspaces/${TEAM}/tasks/${TASK}`]: tasks[0],
  [`/v1/workspaces/${TEAM}/tasks/${TASK}/assignments`]: assignments,
  [`/v1/workspaces/${TEAM}/polls`]: [
    poll(1, 'Dönem projesinin konusu ne olsun?', 'open'),
    poll(2, 'Toplantı günü', 'closed'),
  ],
};

const membershipRows = people.map((p, i) => ({
  id: id('3e000000', i + 1),
  seasonId: SEASON,
  state: i === 3 ? 'unlinked' : 'active',
  ...(i === 3 ? {} : { userId: p.id }),
  name: `${p.firstName} ${p.lastName}`,
  email: p.email,
  amountKurus: 2000,
  method: i % 2 ? 'transfer' : 'cash',
  receivedBy: { id: people[1].id, name: 'Mehmet Emre Karadenizlioğlu' },
  receivedOn: at(-i).slice(0, 10),
  recordedBy: { id: people[i ? 1 : 0].id, name: i ? 'Mehmet Emre Karadenizlioğlu' : 'Ada Defne' },
  recordedAt: at(-i),
}));

/** GET /v1/memberships/years: the year now, and the one before it. */
export const MEMBERSHIP_YEARS = [
  {
    seasonId: SEASON,
    label: '2026–2027',
    startsOn: at(-100).slice(0, 10),
    endsOn: at(250).slice(0, 10),
    feeKurus: 2000,
    state: 'current',
    members: 4,
    unlinked: 1,
    duplicates: 0,
    cancelled: 0,
    amountKurus: 8000,
    receivers: [
      {
        receiver: { id: people[1].id, name: 'Mehmet Emre Karadenizlioğlu' },
        payments: 4,
        amountKurus: 8000,
      },
    ],
  },
  {
    seasonId: id('5e5e5e5e', 2),
    label: '2025–2026',
    startsOn: at(-465).slice(0, 10),
    endsOn: at(-101).slice(0, 10),
    feeKurus: 1500,
    state: 'past',
    members: 0,
    unlinked: 0,
    duplicates: 0,
    cancelled: 0,
    amountKurus: 0,
    receivers: [],
  },
];
READS['/v1/memberships/years'] = MEMBERSHIP_YEARS;
READS[`/v1/users/${PERSON}/memberships`] = {
  status: 'not_member',
  year: MEMBERSHIP_YEARS[0],
  items: [{ ...membershipRows[0], state: 'cancelled', year: MEMBERSHIP_YEARS[0] }],
};
/** The reader's own year, unpaid: the strip over every page. */
export const OWN_UNPAID = {
  status: 'not_member',
  year: {
    ...MEMBERSHIP_YEARS[0],
    paymentNote: 'Kulüp odasında elden ya da havaleyle.\nIBAN: TR00 0000 0000 0000 0000 0000 00',
  },
  reminder: true,
  past: [],
};
READS['/v1/memberships'] = {
  items: membershipRows,
  total: membershipRows.length,
  page: 1,
  size: 25,
};

/** Keycloak's answer behind /api/handoff-targets, which the panel's own server reads. */
export const HANDOFF_TARGETS = {
  targets: [
    {
      clientId: 'account-center',
      name: 'Hesabım ve oturumlar',
      rootUrl: 'https://my.yildizskylab.com',
      originAllowed: true,
      enabled: true,
      signInPath: '/login',
      returnParam: 'next',
    },
    {
      clientId: 'forms',
      name: 'SkyForms',
      rootUrl: 'https://forms.yildizskylab.com',
      originAllowed: true,
      enabled: false,
    },
  ],
};
export const PERSON_TICKETS = tickets.slice(0, 2);
