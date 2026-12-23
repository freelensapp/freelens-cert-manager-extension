/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Decides what "Delete (stuck)" on an Order or Challenge really does in each
 * state, so its dialog promises only what cert-manager actually does.
 *
 * Deleting an Order or Challenge that is still working (`pending`, `processing`
 * or `ready`) makes cert-manager recreate it. Deleting one that has failed
 * (`invalid`, `expired`, `errored`) restarts nothing: only Force Renew on the
 * Certificate starts a new attempt. The planner is a pure function so the four
 * cases can be unit-tested without the host.
 */

import { acmeStateLabel, getChallengeStatus, getOrderStatus } from "../../common/api/accessors";

import type { Renderer } from "@freelensapp/extensions";

import type { AcmeState } from "../../common/api";

type AnyObj = Renderer.K8sApi.KubeObject;

/** cert-manager writes this on an Order with the Certificate that owns it. */
const CERTIFICATE_NAME_ANNOTATION = "cert-manager.io/certificate-name";

/** The ACME states from which cert-manager never restarts issuance on its own. */
export function isFailedAcmeState(state: AcmeState | undefined): boolean {
  return state === "invalid" || state === "expired" || state === "errored";
}

function annotationValue(obj: AnyObj, key: string): string | undefined {
  const meta = (obj as { metadata?: { annotations?: Record<string, string> } }).metadata;
  return meta?.annotations?.[key];
}

function hasOwnerOfKind(obj: AnyObj, kind: string): boolean {
  const meta = (obj as { metadata?: { ownerReferences?: Array<{ kind?: string }> } }).metadata;
  return (meta?.ownerReferences ?? []).some((r) => r.kind === kind);
}

/** The parent Order's name of a Challenge, from its owner references. */
export function orderNameOfChallenge(challenge: AnyObj): string | undefined {
  const meta = (challenge as { metadata?: { ownerReferences?: Array<{ kind?: string; name?: string }> } }).metadata;
  return (meta?.ownerReferences ?? []).find((r) => r.kind === "Order")?.name;
}

export interface StuckDeletePlan {
  /** What the OK button does: delete the object, or open the Certificate. */
  action: "delete" | "open-certificate";
  labelOk: string;
  /** Message lines; the dialog renders them as one element (a flex row drops `\n`). */
  lines: string[];
  /** The Certificate to open, when `action` is `open-certificate`. */
  certificate?: { namespace: string; name: string };
}

/**
 * The Certificate an Order belongs to, from its `certificate-name` annotation,
 * but only when the Order is owned by a CertificateRequest — the chain Force
 * Renew drives. Without either, nothing recreates the Order.
 */
function certificateOfOrder(order: AnyObj): { namespace: string; name: string } | undefined {
  const name = annotationValue(order, CERTIFICATE_NAME_ANNOTATION);
  if (!name || !hasOwnerOfKind(order, "CertificateRequest")) return undefined;
  return { namespace: order.getNs() ?? "", name };
}

export function planOrderStuckDelete(order: AnyObj): StuckDeletePlan {
  const ns = order.getNs() ?? "";
  const name = order.getName();
  const state = getOrderStatus(order).state;
  const label = acmeStateLabel(state);

  if (!isFailedAcmeState(state)) {
    return {
      action: "delete",
      labelOk: "Delete",
      lines: [
        `Delete stuck Order "${name}" in namespace "${ns}" (state: ${label})?`,
        "cert-manager creates a new Order.",
      ],
    };
  }

  const certificate = certificateOfOrder(order);
  if (certificate) {
    return {
      action: "open-certificate",
      labelOk: "Open Certificate",
      certificate,
      lines: [
        `Order "${name}" in namespace "${ns}" is ${label}.`,
        `Deleting it restarts nothing. Use Force Renew on Certificate "${certificate.name}" to start a new attempt.`,
      ],
    };
  }

  return {
    action: "delete",
    labelOk: "Delete",
    lines: [
      `Delete Order "${name}" in namespace "${ns}" (state: ${label})?`,
      "Deleting it restarts nothing; nothing recreates this Order.",
    ],
  };
}

/** Appended whenever the dialog actually deletes a Challenge (it has finalizers). */
const CHALLENGE_FINALIZER_LINE =
  "If its solver resources cannot be cleaned up, it stays in Terminating; its events say why.";

/**
 * What the read of a Challenge's parent Order found: the Order, no Order of that
 * name (`gone`), the reason it could not be read (`failure`), or `null` for a
 * Challenge that names no Order.
 */
export type ParentOrder = { order: AnyObj } | { gone: string } | { failure: string; name: string } | null;

export function planChallengeStuckDelete(challenge: AnyObj, parent: ParentOrder): StuckDeletePlan {
  const order = parent && "order" in parent ? parent.order : null;
  const ns = challenge.getNs() ?? "";
  const name = challenge.getName();
  const cState = getChallengeStatus(challenge).state;
  const cLabel = acmeStateLabel(cState);
  const oState = order ? getOrderStatus(order).state : undefined;
  const question = `Delete stuck Challenge "${name}" in namespace "${ns}" (state: ${cLabel})?`;

  // The Challenge belongs to a failed Order: deleting it restarts nothing.
  if (order && isFailedAcmeState(oState)) {
    const orderName = order.getName();
    const certificate = certificateOfOrder(order);
    const belongs = `Challenge "${name}" in namespace "${ns}" belongs to Order "${orderName}", which is ${acmeStateLabel(oState)}.`;
    if (certificate) {
      return {
        action: "open-certificate",
        labelOk: "Open Certificate",
        certificate,
        lines: [
          belongs,
          `Deleting it restarts nothing. Use Force Renew on Certificate "${certificate.name}" to start a new attempt.`,
        ],
      };
    }
    return {
      action: "delete",
      labelOk: "Delete",
      lines: [belongs, "Deleting it restarts nothing; nothing recreates it.", CHALLENGE_FINALIZER_LINE],
    };
  }

  // Not failed, under an Order still working: the Order recreates it.
  if (!isFailedAcmeState(cState) && (oState === "pending" || oState === "processing" || oState === "ready")) {
    return {
      action: "delete",
      labelOk: "Delete",
      lines: [question, "Its Order recreates it.", CHALLENGE_FINALIZER_LINE],
    };
  }

  // The Order is gone: nothing is left to recreate the Challenge.
  if (parent && "gone" in parent) {
    return {
      action: "delete",
      labelOk: "Delete",
      lines: [
        question,
        `Its Order "${parent.gone}" is gone; nothing recreates the Challenge.`,
        CHALLENGE_FINALIZER_LINE,
      ],
    };
  }

  // Any other Challenge (failed under an Order still in progress, or its Order
  // could not be read): deleting it promises no retry.
  return {
    action: "delete",
    labelOk: "Delete",
    lines: [
      question,
      ...(parent && "failure" in parent ? [`Its Order "${parent.name}": ${parent.failure}.`] : []),
      "This does not promise a retry.",
      CHALLENGE_FINALIZER_LINE,
    ],
  };
}
