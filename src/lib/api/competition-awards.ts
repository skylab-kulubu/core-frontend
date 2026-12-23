import type { CertificateBatch, CertificateMailState } from './certificates';
import { coreFetch, coreFetchBlob } from './core';

/** What an Entrant gets with the published result (core docs/competitions.md, "Awards"). */
export type Award = {
  id: string;
  title: string;
  /** By the place, or to whom an organizer gives it. */
  kind: 'rank_range' | 'manual';
  /** The first and the last place it goes to, both included; null for a manual one. */
  rankFrom: number | null;
  rankTo: number | null;
  /** Its place in the whole list, archived ones counted, from 1 on. */
  position: number;
  /** The Entrants a manual one is given to. */
  recipients: string[];
  /** A published version names it: it is archived, not deleted. */
  published: boolean;
  /** Absent on one that counts. */
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type AwardInput = {
  title: string;
  kind: Award['kind'];
  rankFrom?: number;
  rankTo?: number;
};

export type AwardChange = { title?: string; rankFrom?: number; rankTo?: number; position?: number };

/** A certificate of an Award, without its owner's address. */
export type AwardCertificate = {
  serial: string;
  ticketId: string;
  recipientName: string;
  award: { awardId: string; title: string; rank?: number | null; teamName?: string };
  status: 'valid' | 'revoked';
  issuedAt: string;
  revokedAt?: string;
  mail?: CertificateMailState;
};

/** `queuedCount`: those being made now too. */
export type AwardBatch = Pick<
  CertificateBatch,
  'id' | 'reason' | 'status' | 'queuedCount' | 'failedCount' | 'createdAt'
> & { awardId: string };

/** A Competition's Award certificates (core docs/award-certificates.md). */
export type AwardCertificates = {
  /** The last published version; absent before one. */
  latestVersion?: number;
  /** The version they stand on; core moves them to a later one by itself. */
  issuedVersion?: number;
  canIssue: boolean;
  /** False while their mails wait for a switch in core. */
  mailOn: boolean;
  /** The template each Award that counts prints now. */
  awards: Array<{
    awardId: string;
    title: string;
    templateId: string;
    templateName: string;
    source: string;
  }>;
  /** Newest first, one for each Award or reissue; without their jobs. */
  batches: AwardBatch[];
  /** Revoked ones too. */
  certificates: AwardCertificate[];
};

/** What asking for the certificates did, each a number of certificates. */
export type AwardIssue = {
  queued: number;
  /** Waiting already. */
  pending: number;
  unchanged: number;
  /** Of an Award this version does not give. */
  revoked: number;
  /** No active ticket, name or address. */
  withoutRecipient: number;
  /** Revoked by a person: not issued again. */
  revokedByHand: number;
  mailsQueued: number;
};

/** The places an Award goes to: "1. derece", "4–10. derece". */
export const rankWords = (from: number | null, to: number | null) =>
  from === to ? `${from}. derece` : `${from}–${to}. derece`;

const competition = (id: string) => `/v1/competitions/${encodeURIComponent(id)}`;
const awards = (id: string) => `${competition(id)}/awards`;
const award = (id: string, awardId: string) => `${awards(id)}/${encodeURIComponent(awardId)}`;

export const awardsApi = {
  /** In the list's order, archived ones too; 404 from a core without Awards. */
  list: (id: string) => coreFetch<Award[]>(awards(id), { cache: 'no-store' }),
  create: (id: string, body: AwardInput) =>
    coreFetch<Award>(awards(id), { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, awardId: string, body: AwardChange) =>
    coreFetch<Award>(award(id, awardId), { method: 'PATCH', body: JSON.stringify(body) }),
  /** One a published version names: 409 `award_published`. */
  remove: (id: string, awardId: string) =>
    coreFetch<void>(award(id, awardId), { method: 'DELETE' }),
  archive: (id: string, awardId: string) =>
    coreFetch<Award>(`${award(id, awardId)}/archive`, { method: 'POST' }),
  restore: (id: string, awardId: string) =>
    coreFetch<Award>(`${award(id, awardId)}/restore`, { method: 'POST' }),
  give: (id: string, awardId: string, entrantId: string) =>
    coreFetch<Award>(`${award(id, awardId)}/recipients`, {
      method: 'POST',
      body: JSON.stringify({ entrantId }),
    }),
  take: (id: string, awardId: string, entrantId: string) =>
    coreFetch<Award>(`${award(id, awardId)}/recipients/${encodeURIComponent(entrantId)}`, {
      method: 'DELETE',
    }),
  /** 404 from a core without them, 403 for who may not read the Event's certificates. */
  certificates: (id: string) =>
    coreFetch<AwardCertificates>(`${competition(id)}/certificates`, { cache: 'no-store' }),
  /** Safe to repeat: issues what is missing or failed of the last published version. */
  issueCertificates: (id: string, version: number) =>
    coreFetch<AwardIssue>(`${competition(id)}/results/${version}/certificates`, {
      method: 'POST',
    }),
  /** The certificate as a PDF with sample data. */
  previewCertificate: (id: string, awardId: string) =>
    coreFetchBlob(`${award(id, awardId)}/certificate-preview`),
};
