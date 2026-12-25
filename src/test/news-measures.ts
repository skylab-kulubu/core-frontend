import type { NewsMeasures } from '@/lib/api/news-measures';

/** core's answers of what came of a News: a usual one, one with zeros and one of few people. */
export const USUAL: NewsMeasures = {
  newsId: 'usual',
  email: {
    sends: 2,
    recipients: 214,
    sent: 209,
    undelivered: 3,
    tracked: 180,
    openers: 96,
    clickers: 31,
    smallGroup: false,
    readAt: '2026-12-25T06:00:00Z',
  },
  links: {
    total: 1340,
    scans: 25,
    automated: 61,
    smallGroup: false,
    daily: [
      { day: '2026-12-20', count: 1210 },
      { day: '2026-12-21', count: 118 },
      { day: '2026-12-22', count: 0 },
      { day: '2026-12-23', count: 12 },
    ],
    sources: [
      { source: 'instagram', count: 1190 },
      { source: 'whatsapp', count: 120 },
      { source: 'other', count: 30 },
    ],
  },
};

/** Nobody clicked, and how many it did not reach is not known. */
export const QUIET: NewsMeasures = {
  newsId: 'quiet',
  email: {
    sends: 1,
    recipients: 48,
    sent: 48,
    undelivered: null,
    tracked: 41,
    openers: 6,
    clickers: 0,
    smallGroup: false,
    readAt: '2026-12-25T06:00:00Z',
  },
  links: {
    total: 0,
    scans: 0,
    automated: 0,
    smallGroup: false,
    daily: [],
    sources: [],
  },
};

/** Fewer than ten people tracked; two days and the channels withheld. */
export const FEW: NewsMeasures = {
  newsId: 'few',
  email: {
    sends: 1,
    recipients: 12,
    sent: 12,
    undelivered: 0,
    tracked: null,
    openers: null,
    clickers: null,
    smallGroup: true,
    readAt: '2026-12-25T06:00:00Z',
  },
  links: {
    total: 64,
    scans: null,
    automated: 9,
    smallGroup: true,
    daily: [
      { day: '2026-12-20', count: 41 },
      { day: '2026-12-21', count: null },
      { day: '2026-12-22', count: null },
    ],
    sources: null,
  },
};

/** As the list's answer has it: without the days and the channels. */
export function inList(measures: NewsMeasures): NewsMeasures {
  if (!measures.links) return measures;
  const { total, scans, automated, smallGroup } = measures.links;
  return { ...measures, links: { total, scans, automated, smallGroup } };
}
