/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Builds the SelfSubjectAccessReview attributes each write action needs, from
 * the object it acts on. Pure functions, so the signer-name format and the
 * group/resource mapping are unit-tested. See the Permissions table in the
 * README.
 */

import { getCertReqSpec } from "../../common/api/accessors";

import type { Renderer } from "@freelensapp/extensions";

import type { ResourceAttributes } from "../hooks/use-access-review";

type AnyObj = Renderer.K8sApi.KubeObject;

const CERT_MANAGER_GROUP = "cert-manager.io";

/** group, resource and scope of each kind this extension edits. */
const KIND_RESOURCE: Record<string, { group: string; resource: string; namespaced: boolean }> = {
  Certificate: { group: "cert-manager.io", resource: "certificates", namespaced: true },
  CertificateRequest: { group: "cert-manager.io", resource: "certificaterequests", namespaced: true },
  Issuer: { group: "cert-manager.io", resource: "issuers", namespaced: true },
  ClusterIssuer: { group: "cert-manager.io", resource: "clusterissuers", namespaced: false },
  Order: { group: "acme.cert-manager.io", resource: "orders", namespaced: true },
  Challenge: { group: "acme.cert-manager.io", resource: "challenges", namespaced: true },
};

export function forceRenewReview(cert: AnyObj): ResourceAttributes {
  return {
    group: CERT_MANAGER_GROUP,
    resource: "certificates",
    subresource: "status",
    verb: "update",
    namespace: cert.getNs(),
    name: cert.getName(),
  };
}

export function certificateDeleteReview(cert: AnyObj): ResourceAttributes {
  return {
    group: CERT_MANAGER_GROUP,
    resource: "certificates",
    verb: "delete",
    namespace: cert.getNs(),
    name: cert.getName(),
  };
}

export function orderDeleteReview(order: AnyObj): ResourceAttributes {
  return {
    group: "acme.cert-manager.io",
    resource: "orders",
    verb: "delete",
    namespace: order.getNs(),
    name: order.getName(),
  };
}

export function challengeDeleteReview(challenge: AnyObj): ResourceAttributes {
  return {
    group: "acme.cert-manager.io",
    resource: "challenges",
    verb: "delete",
    namespace: challenge.getNs(),
    name: challenge.getName(),
  };
}

export function clusterIssuerCreateReview(): ResourceAttributes {
  return { group: CERT_MANAGER_GROUP, resource: "clusterissuers", verb: "create" };
}

/** `update` on the object's own kind, for Edit YAML. */
export function editYamlReview(object: AnyObj): ResourceAttributes | null {
  const kind = (object as { kind?: string }).kind;
  const info = kind ? KIND_RESOURCE[kind] : undefined;
  if (!info) return null;
  return {
    group: info.group,
    resource: info.resource,
    verb: "update",
    namespace: info.namespaced ? object.getNs() : undefined,
    name: object.getName(),
  };
}

/**
 * The `approve` verb on the issuer's signer, which decides Approve and Deny.
 * cert-manager accepts either the exact signer name or a wildcard, so both are
 * returned (an OR). A non cert-manager issuer group has no signer here, so the
 * action is not gated — returns null.
 */
export function approveSignerReviews(cr: AnyObj): ResourceAttributes[] | null {
  const issuerRef = getCertReqSpec(cr).issuerRef;
  if (!issuerRef) return null;

  const group = issuerRef.group ?? "";
  if (group !== "" && group !== CERT_MANAGER_GROUP) return null;

  const kind = issuerRef.kind || "Issuer";
  const names =
    kind === "ClusterIssuer"
      ? [`clusterissuers.cert-manager.io/${issuerRef.name}`, "clusterissuers.cert-manager.io/*"]
      : [`issuers.cert-manager.io/${cr.getNs() ?? ""}.${issuerRef.name}`, "issuers.cert-manager.io/*"];

  // signers is cluster-scoped: no namespace.
  return names.map((name) => ({ group: CERT_MANAGER_GROUP, resource: "signers", verb: "approve", name }));
}
