/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Why a Certificate that is not Ready is stuck. A pure function over the raw
 * fields of the issuance chain (model getters read undefined), so it quotes
 * only what cert-manager wrote and never guesses a cause. The 11 cases follow
 * issue #13, first match wins, for the request whose certificate-revision is
 * one past the Certificate's.
 */

export type IssuanceState = "failed" | "blocked" | "waiting";
export type IssuanceStep = "Certificate" | "CertificateRequest" | "Issuer" | "Order" | "Challenge";

export interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
}

export interface CertFacts {
  revision?: number;
  lastFailureTime?: string;
  failedIssuanceAttempts?: number;
  conditions: Condition[];
  selfLink: string;
}

export interface RequestFacts {
  conditions: Condition[];
  failureTime?: string;
  selfLink: string;
}

export interface ChallengeFacts {
  state?: string;
  reason?: string;
  selfLink: string;
}

export interface OrderFacts {
  state?: string;
  reason?: string;
  selfLink: string;
  challenges: ChallengeFacts[];
}

export interface IssuerFacts {
  /** false means the issuer's Ready condition is not True. */
  ready: boolean;
  readyMessage?: string;
  selfLink: string;
}

export interface IssuanceInput {
  certificate: CertFacts;
  /** The request at revision+1, or undefined (case 1). */
  request?: RequestFacts;
  /** That request's Order, or undefined. */
  order?: OrderFacts;
  /**
   * The issuer of a cert-manager.io issuer group, when its store was readable;
   * undefined when the group is a third party, or the issuer is not loaded.
   */
  issuer?: IssuerFacts;
  /** Kinds whose store could not be read, so no cause is stated from them. */
  unreadable?: { order?: boolean; challenge?: boolean };
}

export interface Explanation {
  step: IssuanceStep;
  state: IssuanceState;
  link: string;
  /** The quoted raw field; undefined when none was reported. */
  reported?: string;
  /** With no reported field, the object's Events hold the cause. */
  pointToEvents: boolean;
  nextStep: string;
  /** Set only on a recorded failure. */
  lastFailureTime?: string;
  /** Set only on a recorded failure, except cases 2 and 4, and not once past. */
  nextAttempt?: string;
}

const FAILED_STATES = new Set(["invalid", "expired", "errored"]);
const HOUR_MS = 3_600_000;

function isFailedState(state: string | undefined): boolean {
  return state !== undefined && FAILED_STATES.has(state);
}

function condition(conditions: Condition[], type: string): Condition | undefined {
  return conditions.find((c) => c.type === type);
}

function isTrue(conditions: Condition[], type: string): boolean {
  return condition(conditions, type)?.status === "True";
}

const NEXT_STEP = {
  forceRenew: "Force Renew the Certificate.",
  fixReported: "Fix what is reported, then cert-manager retries.",
  wait: "Nothing: cert-manager is working on it.",
  approve: "Approve the CertificateRequest.",
  deleteOrChange: "Delete the CertificateRequest or change the Certificate, then Force Renew.",
  inProgress: "Force Renew cannot restart a request in progress; its Events say more.",
};

/**
 * cert-manager's default backoff: lastFailureTime + min(32h, 1h * 2^(attempts-1)),
 * 1h when the count is absent. Undefined when there is no failure or it is past.
 */
export function nextAttemptAt(cert: CertFacts, now: number): string | undefined {
  if (!cert.lastFailureTime) return undefined;
  const failed = Date.parse(cert.lastFailureTime);
  if (Number.isNaN(failed)) return undefined;

  const attempts = cert.failedIssuanceAttempts ?? 1;
  const hours = Math.min(32, 2 ** (attempts - 1));
  const at = failed + hours * HOUR_MS;

  return at > now ? new Date(at).toISOString() : undefined;
}

export function explainIssuance(input: IssuanceInput, now: number): Explanation | null {
  const { certificate: cert, request, order, issuer, unreadable } = input;

  if (isTrue(cert.conditions, "Ready")) return null;

  const issuing = condition(cert.conditions, "Issuing");
  const issuingTrue = issuing?.status === "True";
  const ready = condition(cert.conditions, "Ready");
  const recordedFailure = Boolean(cert.lastFailureTime);
  // The Last failure and Next attempt rows, shown on a recorded failure.
  const failureBackoff = (): Pick<Explanation, "lastFailureTime" | "nextAttempt"> =>
    recordedFailure ? { lastFailureTime: cert.lastFailureTime, nextAttempt: nextAttemptAt(cert, now) } : {};

  // 1. No request yet at the target revision.
  if (!request) {
    if (recordedFailure && !issuingTrue) {
      return {
        step: "Certificate",
        state: "failed",
        link: cert.selfLink,
        reported: issuing?.message,
        pointToEvents: !issuing?.message,
        nextStep: NEXT_STEP.forceRenew,
        lastFailureTime: cert.lastFailureTime,
        nextAttempt: nextAttemptAt(cert, now),
      };
    }
    if (issuingTrue) {
      return waiting("Certificate", cert.selfLink, issuing?.message);
    }
    if (ready?.status === "False") {
      return blocked("Certificate", cert.selfLink, ready?.message);
    }
    return waiting("Certificate", cert.selfLink, ready?.message);
  }

  // 2. Denied or an invalid request: a retry can meet it again.
  if (isTrue(request.conditions, "Denied") || isTrue(request.conditions, "InvalidRequest")) {
    const cond = isTrue(request.conditions, "Denied")
      ? condition(request.conditions, "Denied")
      : condition(request.conditions, "InvalidRequest");
    return {
      step: "CertificateRequest",
      state: "failed",
      link: request.selfLink,
      reported: cond?.message,
      pointToEvents: !cond?.message,
      nextStep: NEXT_STEP.deleteOrChange,
      ...(recordedFailure ? { lastFailureTime: cert.lastFailureTime } : {}),
    };
  }

  // 3. Not approved yet.
  if (!isTrue(request.conditions, "Approved")) {
    return {
      step: "CertificateRequest",
      state: "waiting",
      link: request.selfLink,
      pointToEvents: true,
      nextStep: NEXT_STEP.approve,
    };
  }

  const reqReady = condition(request.conditions, "Ready");

  // 4. The request issued, but the Certificate is still not Ready.
  if (reqReady?.status === "True") {
    if (recordedFailure) {
      return {
        step: "Certificate",
        state: "failed",
        link: cert.selfLink,
        reported: issuing?.message,
        pointToEvents: !issuing?.message,
        nextStep: NEXT_STEP.deleteOrChange,
        lastFailureTime: cert.lastFailureTime,
      };
    }
    return waiting("Certificate", cert.selfLink, issuing?.message);
  }

  const orderFailed = order !== undefined && isFailedState(order.state);

  // 5. The request failed (unless its Order failed, which case 8 explains).
  if (reqReady?.status === "False" && reqReady.reason === "Failed" && !orderFailed) {
    const staleFailure =
      request.failureTime !== undefined &&
      issuing?.lastTransitionTime !== undefined &&
      Date.parse(request.failureTime) < Date.parse(issuing.lastTransitionTime);
    if (staleFailure) {
      return waiting("CertificateRequest", request.selfLink, reqReady.message);
    }
    return {
      step: "CertificateRequest",
      state: "failed",
      link: request.selfLink,
      reported: reqReady.message,
      pointToEvents: !reqReady.message,
      nextStep: NEXT_STEP.forceRenew,
      ...failureBackoff(),
    };
  }

  // 6. The issuer is not Ready.
  if (issuer && !issuer.ready) {
    return blocked("Issuer", issuer.selfLink, issuer.readyMessage);
  }

  // 7. No Order.
  if (!order) {
    if (unreadable?.order) {
      return waiting("CertificateRequest", request.selfLink, undefined); // cannot read the Order: no cause stated
    }
    return reqReady?.message
      ? blocked("CertificateRequest", request.selfLink, reqReady.message)
      : waiting("CertificateRequest", request.selfLink, undefined);
  }

  const failedChallenge = order.challenges.find((ch) => isFailedState(ch.state));

  // 8. The Order failed.
  if (isFailedState(order.state)) {
    if (failedChallenge) {
      return {
        step: "Challenge",
        state: "failed",
        link: failedChallenge.selfLink,
        reported: failedChallenge.reason,
        pointToEvents: !failedChallenge.reason,
        nextStep: NEXT_STEP.forceRenew,
        ...failureBackoff(),
      };
    }
    return {
      step: "Order",
      state: "failed",
      link: order.selfLink,
      reported: order.reason,
      pointToEvents: !order.reason,
      nextStep: NEXT_STEP.forceRenew,
      ...failureBackoff(),
    };
  }

  // 9. A Challenge failed while the Order is still in progress.
  if (failedChallenge) {
    return {
      step: "Challenge",
      state: "failed",
      link: failedChallenge.selfLink,
      reported: failedChallenge.reason,
      pointToEvents: !failedChallenge.reason,
      nextStep: NEXT_STEP.inProgress,
      ...failureBackoff(),
    };
  }

  // 10. A Challenge is still being solved.
  const pendingChallenge = order.challenges[0];
  if (pendingChallenge) {
    return pendingChallenge.reason
      ? blocked("Challenge", pendingChallenge.selfLink, pendingChallenge.reason)
      : waiting("Challenge", pendingChallenge.selfLink, undefined);
  }

  // 11. Waiting at the Order.
  return waiting("Order", order.selfLink, order.reason);
}

function blocked(step: IssuanceStep, link: string, reported: string | undefined): Explanation {
  return { step, state: "blocked", link, reported, pointToEvents: !reported, nextStep: NEXT_STEP.fixReported };
}

function waiting(step: IssuanceStep, link: string, reported: string | undefined): Explanation {
  return { step, state: "waiting", link, reported, pointToEvents: !reported, nextStep: NEXT_STEP.wait };
}
