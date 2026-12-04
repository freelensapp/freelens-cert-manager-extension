/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Search fields, sort keys and the Certificate health tiles for the six list
 * pages. Pure functions that read through accessors.ts (a model getter on a
 * host object reads undefined), so the values can be unit-tested.
 *
 * Sort keys never return undefined or NaN, which would break the order: a
 * missing or unparseable `notAfter` sorts last ascending, and a missing string
 * sorts as empty.
 */

import {
  getCertReqSpec,
  getCertSpec,
  getCertStatus,
  getChallengeSpec,
  getChallengeStatus,
  getClusterIssuerType,
  getIssuerType,
  getOrderSpec,
  getOrderStatus,
  isCertReady,
  isCertReqApproved,
  isCertReqDenied,
  isCertReqReady,
  isClusterIssuerReady,
  isIssuerReady,
} from "../../common/api/accessors";

import type { Renderer } from "@freelensapp/extensions";

type AnyObj = Renderer.K8sApi.KubeObject;

const DAY_MS = 86_400_000;

/** Whole days from `now` until `notAfter`; null when it is missing or unparseable. */
export function expiryDays(notAfter: string | undefined, now: number): number | null {
  if (!notAfter) return null;
  const at = Date.parse(notAfter);
  if (Number.isNaN(at)) return null;
  return Math.floor((at - now) / DAY_MS);
}

/** Sort key for Validity: the expiry time in ms, missing/unparseable last ascending. */
export function notAfterSortKey(notAfter: string | undefined): number {
  if (!notAfter) return Number.MAX_SAFE_INTEGER;
  const at = Date.parse(notAfter);
  return Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : at;
}

function issuerText(issuerRef: { kind: string; name: string } | undefined): string | undefined {
  return issuerRef ? `${issuerRef.kind}/${issuerRef.name}` : undefined;
}

// ── Certificate health tiles ──────────────────────────────────────────────────

export type CertTile = "total" | "ready" | "notReady" | "expiring" | "expired";

export const EXPIRING_SOON_DAYS = 30;

export function certMatchesTile(cert: AnyObj, tile: CertTile, now: number): boolean {
  if (tile === "total") return true;
  const ready = isCertReady(cert);
  if (tile === "ready") return ready;
  if (tile === "notReady") return !ready;

  const days = expiryDays(getCertStatus(cert).notAfter, now);
  if (days === null) return false;
  if (tile === "expiring") return days >= 0 && days < EXPIRING_SOON_DAYS;
  return days < 0; // "expired"
}

// ── Search fields (combined with getSearchFields() on each page) ──────────────

/**
 * The fields a list searches: the host's getSearchFields() plus the kind's
 * extra fields, with every missing value dropped. The host matches an
 * `undefined` field as the literal text "undefined" — a ClusterIssuer's
 * namespace from getSearchFields() among them, and any extra field that can be
 * absent — so without this a search for "fin" would hit "undefined".
 */
export function searchFields(obj: AnyObj, extra: (string | undefined)[]): string[] {
  return [...obj.getSearchFields(), ...extra].filter((v): v is string => v != null);
}

export function certificateSearch(cert: AnyObj): (string | undefined)[] {
  const spec = getCertSpec(cert);
  return [spec.secretName, spec.commonName, ...(spec.dnsNames ?? []), issuerText(spec.issuerRef)];
}

export function certRequestSearch(cr: AnyObj): (string | undefined)[] {
  return [issuerText(getCertReqSpec(cr).issuerRef)];
}

export function issuerSearch(issuer: AnyObj): (string | undefined)[] {
  return [getIssuerType(issuer)];
}

export function clusterIssuerSearch(issuer: AnyObj): (string | undefined)[] {
  return [getClusterIssuerType(issuer)];
}

export function orderSearch(order: AnyObj): (string | undefined)[] {
  const spec = getOrderSpec(order);
  return [...(spec.dnsNames ?? []), spec.commonName, issuerText(spec.issuerRef), getOrderStatus(order).state];
}

export function challengeSearch(challenge: AnyObj): (string | undefined)[] {
  const spec = getChallengeSpec(challenge);
  return [spec.dnsName, spec.type, issuerText(spec.issuerRef), getChallengeStatus(challenge).state];
}

// ── Sort keys ─────────────────────────────────────────────────────────────────

const name = (o: AnyObj): string => o.getName();
const namespace = (o: AnyObj): string => o.getNs() ?? "";

export const certificateSort = {
  name,
  namespace,
  ready: (o: AnyObj): number => (isCertReady(o) ? 1 : 0),
  secret: (o: AnyObj): string => getCertSpec(o).secretName ?? "",
  validity: (o: AnyObj): number => notAfterSortKey(getCertStatus(o).notAfter),
};

export const certRequestSort = {
  name,
  namespace,
  ready: (o: AnyObj): number => (isCertReqReady(o) ? 1 : 0),
  approved: (o: AnyObj): number => (isCertReqApproved(o) ? 1 : isCertReqDenied(o) ? -1 : 0),
  issuer: (o: AnyObj): string => issuerText(getCertReqSpec(o).issuerRef) ?? "",
};

export const issuerSort = {
  name,
  namespace,
  ready: (o: AnyObj): number => (isIssuerReady(o) ? 1 : 0),
  type: (o: AnyObj): string => getIssuerType(o),
};

export const clusterIssuerSort = {
  name,
  ready: (o: AnyObj): number => (isClusterIssuerReady(o) ? 1 : 0),
  type: (o: AnyObj): string => getClusterIssuerType(o),
};

export const orderSort = {
  name,
  namespace,
  state: (o: AnyObj): string => getOrderStatus(o).state ?? "",
  issuer: (o: AnyObj): string => issuerText(getOrderSpec(o).issuerRef) ?? "",
  dns: (o: AnyObj): string => (getOrderSpec(o).dnsNames ?? []).join(", "),
};

export const challengeSort = {
  name,
  namespace,
  state: (o: AnyObj): string => getChallengeStatus(o).state ?? "",
  domain: (o: AnyObj): string => getChallengeSpec(o).dnsName ?? "",
  type: (o: AnyObj): string => getChallengeSpec(o).type ?? "",
  issuer: (o: AnyObj): string => issuerText(getChallengeSpec(o).issuerRef) ?? "",
};
