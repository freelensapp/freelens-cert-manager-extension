/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Why a Certificate that is not Ready is stuck. A pure function over the raw
 * fields of the issuance chain (model getters read undefined), so it quotes
 * only what cert-manager wrote and never guesses a cause. The 11 cases follow
 * issue #13, first match wins, for the request whose certificate-revision is
 * one past the Certificate's.
 *
 * An object that could not be read is not an absent one. Where a case would
 * rest on its absence, the cause is unknown, and the explanation names what
 * could not be read and why. What a readable Order or Challenge reports stands
 * without the issuer, which is then named next to it.
 */

export type IssuanceState = "failed" | "blocked" | "waiting" | "unknown";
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
   * The issuer of a cert-manager.io issuer group; undefined when the group is a
   * third party, or the issuer is not in its store.
   */
  issuer?: IssuerFacts;
  /** The issuer is known not to be ACME: no Order exists, so none is missed. */
  withoutOrder?: boolean;
  /** Why the store of a kind could not be read. An object it still has is given all the same. */
  unreadable?: Partial<Record<UnreadableStep, string>>;
}

/** The Certificate is the object of the panel, so it is always there. */
export type UnreadableStep = Exclude<IssuanceStep, "Certificate">;

export interface Unread {
  step: UnreadableStep;
  /** The text of the failed read. */
  reason: string;
}

interface Facts {
  /** What could not be read and could change the explanation; undefined when there is nothing. */
  unread?: Unread[];
  /** The quoted raw field; undefined when none was reported. */
  reported?: string;
  /** Set only on a recorded failure. */
  lastFailureTime?: string;
}

/** No cause is stated: it depends on what could not be read. */
export interface UnknownCause extends Facts {
  state: "unknown";
  unread: Unread[];
  /** The object `reported` is quoted from, the last one of the chain that was read. */
  reportedBy?: IssuanceStep;
}

export interface KnownStep extends Facts {
  step: IssuanceStep;
  state: Exclude<IssuanceState, "unknown">;
  link: string;
  /** With no reported field, the object's Events hold the cause. */
  pointToEvents: boolean;
  nextStep: string;
  /** Set only on a recorded failure, except cases 2 and 4, and not once past. */
  nextAttempt?: string;
}

export type Explanation = KnownStep | UnknownCause;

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
  const { certificate: cert, request, order, issuer, withoutOrder, unreadable } = input;

  if (isTrue(cert.conditions, "Ready")) return null;

  const issuing = condition(cert.conditions, "Issuing");
  const issuingTrue = issuing?.status === "True";
  const ready = condition(cert.conditions, "Ready");
  const recordedFailure = Boolean(cert.lastFailureTime);
  // The Last failure and Next attempt rows, shown on a recorded failure.
  const failureBackoff = (): Pick<KnownStep, "lastFailureTime" | "nextAttempt"> =>
    recordedFailure ? { lastFailureTime: cert.lastFailureTime, nextAttempt: nextAttemptAt(cert, now) } : {};

  // What is not in its store although the store could not be read.
  const missing = (step: UnreadableStep, found: unknown): Unread[] => {
    const reason = unreadable?.[step];
    return !found && reason ? [{ step, reason }] : [];
  };
  const unknown = (unread: Unread[], reportedBy?: IssuanceStep, reported?: string): UnknownCause => ({
    state: "unknown",
    unread,
    ...(reported ? { reportedBy, reported } : {}),
    ...(recordedFailure ? { lastFailureTime: cert.lastFailureTime } : {}),
  });

  const unreadRequest = missing("CertificateRequest", request);
  if (unreadRequest.length > 0) return unknown(unreadRequest);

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
  const unreadOrder = withoutOrder ? [] : missing("Order", order);

  // 5. The request failed (unless its Order failed, which case 8 explains).
  if (reqReady?.status === "False" && reqReady.reason === "Failed" && !orderFailed) {
    // The Order may have failed too, and then holds the cause.
    if (unreadOrder.length > 0) return unknown(unreadOrder, "CertificateRequest", reqReady.message);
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

  const unreadIssuer = missing("Issuer", issuer);

  // 7. No Order.
  if (!order) {
    const unread = [...unreadIssuer, ...unreadOrder];
    if (unread.length > 0) return unknown(unread, "CertificateRequest", reqReady?.message);
    return reqReady?.message
      ? blocked("CertificateRequest", request.selfLink, reqReady.message)
      : waiting("CertificateRequest", request.selfLink, undefined);
  }

  const failedChallenge = order.challenges.find((ch) => isFailedState(ch.state));
  const unreadChallenge = missing("Challenge", order.challenges.length > 0);
  // Named next to what an Order or a Challenge reports.
  const alsoUnread = unreadIssuer.length > 0 ? { unread: unreadIssuer } : {};

  // A Challenge holds the reason its Order failed or does not go on (cases 8 to 11).
  if (unreadChallenge.length > 0) return unknown([...unreadIssuer, ...unreadChallenge], "Order", order.reason);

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
        ...alsoUnread,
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
      ...alsoUnread,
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
      ...alsoUnread,
    };
  }

  const pendingChallenge = order.challenges[0];

  // Nothing failed and nothing is reported: an issuer that is not Ready would explain it.
  if (unreadIssuer.length > 0 && !(pendingChallenge ?? order).reason) return unknown(unreadIssuer);

  // 10. A Challenge is still being solved.
  if (pendingChallenge) {
    return {
      ...(pendingChallenge.reason
        ? blocked("Challenge", pendingChallenge.selfLink, pendingChallenge.reason)
        : waiting("Challenge", pendingChallenge.selfLink, undefined)),
      ...alsoUnread,
    };
  }

  // 11. Waiting at the Order.
  return { ...waiting("Order", order.selfLink, order.reason), ...alsoUnread };
}

function blocked(step: IssuanceStep, link: string, reported: string | undefined): KnownStep {
  return { step, state: "blocked", link, reported, pointToEvents: !reported, nextStep: NEXT_STEP.fixReported };
}

function waiting(step: IssuanceStep, link: string, reported: string | undefined): KnownStep {
  return { step, state: "waiting", link, reported, pointToEvents: !reported, nextStep: NEXT_STEP.wait };
}
