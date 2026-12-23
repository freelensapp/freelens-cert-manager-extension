/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Walks the cert-manager issuance chain — Certificate -> CertificateRequest ->
 * Order -> Challenge(s) — from whichever object's drawer is open. Matching is
 * by uid, not name: a request is named `<certificate>-<revision>` by default,
 * so two Certificates named `web` in two namespaces would otherwise list each
 * other's `web-1`.
 *
 * Pure, so the chain can be unit-tested without the host. It tells a missing
 * step (store readable, nothing found — a natural end, e.g. a non-ACME chain
 * with no Order) from an unreadable one (store failed, e.g. no permission),
 * which issue #13 builds on. An object that is in a store is shown whatever
 * the store says of its last load, which may have failed for another namespace.
 */

export type ChainKind = "Certificate" | "CertificateRequest" | "Order" | "Challenge";

export const CHAIN_KINDS: ChainKind[] = ["Certificate", "CertificateRequest", "Order", "Challenge"];

export interface ChainNode {
  kind: ChainKind;
  uid: string;
  name: string;
  namespace: string;
  ownerUids: string[];
  /** cert-manager.io/certificate-revision, for picking the newest request. */
  revision?: number;
  /** A short state label, e.g. "Ready" or the ACME state. */
  state?: string;
  /** The status message or reason, shown as the row's title. */
  message?: string;
  selfLink: string;
}

export interface KindSource {
  nodes: ChainNode[];
  /** false when the last load of the store failed (e.g. a 403), so a missing object may exist. */
  readable: boolean;
  /** Why it is not readable, as `readFailureText` puts it. */
  failure?: string;
  /** false when the cluster does not serve this kind, so it is skipped entirely. */
  served: boolean;
}

export type ChainSources = Record<ChainKind, KindSource>;

export type ChainStep =
  { kind: ChainKind; node: ChainNode; current: boolean } | { kind: ChainKind; unavailable: true; failure?: string };

function byId(nodes: ChainNode[]): Map<string, ChainNode> {
  return new Map(nodes.map((n) => [n.uid, n]));
}

function ownerIn(node: ChainNode, owners: Map<string, ChainNode>): ChainNode | undefined {
  for (const uid of node.ownerUids) {
    const owner = owners.get(uid);
    if (owner) return owner;
  }
  return undefined;
}

function childrenOf(nodes: ChainNode[], ownerUid: string): ChainNode[] {
  return nodes.filter((n) => n.ownerUids.includes(ownerUid));
}

/** The request with the highest numeric revision (10 over 9), name as a tiebreak. */
export function newestRequest(requests: ChainNode[]): ChainNode | undefined {
  if (requests.length === 0) return undefined;
  return [...requests].sort((a, b) => (b.revision ?? -1) - (a.revision ?? -1) || b.name.localeCompare(a.name))[0];
}

export function buildIssuanceChain(currentUid: string, sources: ChainSources): ChainStep[] {
  const certById = byId(sources.Certificate.nodes);
  const reqById = byId(sources.CertificateRequest.nodes);
  const orderById = byId(sources.Order.nodes);
  const chalById = byId(sources.Challenge.nodes);

  const current =
    certById.get(currentUid) ?? reqById.get(currentUid) ?? orderById.get(currentUid) ?? chalById.get(currentUid);

  let certificate: ChainNode | undefined;
  let request: ChainNode | undefined;
  let order: ChainNode | undefined;
  let challenge: ChainNode | undefined;

  switch (current?.kind) {
    case "Certificate":
      certificate = current;
      break;
    case "CertificateRequest":
      request = current;
      break;
    case "Order":
      order = current;
      break;
    case "Challenge":
      challenge = current;
      break;
  }

  // Up: resolve each owner by uid, as far as the loaded stores allow.
  if (challenge && !order) order = ownerIn(challenge, orderById);
  if (order && !request) request = ownerIn(order, reqById);
  if (request && !certificate) certificate = ownerIn(request, certById);

  // Down: from the Certificate pick the newest request, then its Order, then
  // that Order's Challenges. Starting from lower in the chain keeps the object
  // the drawer is on, even when it is not the newest attempt.
  if (certificate && !request) request = newestRequest(childrenOf(sources.CertificateRequest.nodes, certificate.uid));
  if (request && !order) order = childrenOf(sources.Order.nodes, request.uid)[0];
  const orderChallenges = order ? childrenOf(sources.Challenge.nodes, order.uid) : [];

  const have = {
    certificate: !!certificate,
    request: !!request,
    order: !!order,
    challenge: !!challenge || orderChallenges.length > 0,
  };
  const failed = (kind: ChainKind) => sources[kind].served && !sources[kind].readable;
  const unavailable = (kind: ChainKind): ChainStep => ({ kind, unavailable: true, failure: sources[kind].failure });
  const steps: ChainStep[] = [];
  const found = (node: ChainNode): ChainStep => ({ kind: node.kind, node, current: node.uid === currentUid });

  if (certificate) steps.push(found(certificate));
  else if (failed("Certificate") && (have.request || have.order || have.challenge))
    steps.push(unavailable("Certificate"));

  if (request) steps.push(found(request));
  else if (failed("CertificateRequest") && (have.certificate || have.order || have.challenge))
    steps.push(unavailable("CertificateRequest"));

  if (order) steps.push(found(order));
  else if (failed("Order") && (have.request || have.challenge)) steps.push(unavailable("Order"));

  if (orderChallenges.length > 0) {
    for (const ch of orderChallenges) steps.push(found(ch));
  } else if (challenge) {
    // The current object is a Challenge whose Order could not be resolved.
    steps.push(found(challenge));
  } else if (failed("Challenge") && have.order) {
    steps.push(unavailable("Challenge"));
  }

  return steps;
}
