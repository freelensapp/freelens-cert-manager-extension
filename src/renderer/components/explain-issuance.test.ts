/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { describe, expect, it } from "vitest";
import {
  type CertFacts,
  type Condition,
  explainIssuance,
  type IssuanceInput,
  type KnownStep,
  nextAttemptAt,
  type OrderFacts,
  type RequestFacts,
} from "./explain-issuance";

const NOW = Date.parse("2026-06-01T00:00:00Z");

function cond(type: string, status: string, extra: Partial<Condition> = {}): Condition {
  return { type, status, ...extra };
}

function cert(conditions: Condition[], extra: Partial<CertFacts> = {}): CertFacts {
  return { conditions, selfLink: "/cert", ...extra };
}

function request(conditions: Condition[], extra: Partial<RequestFacts> = {}): RequestFacts {
  return { conditions, selfLink: "/request", ...extra };
}

/** The explanation of a chain whose cause is known. */
function explain(input: IssuanceInput): KnownStep | null {
  const result = explainIssuance(input, NOW);
  if (result?.state === "unknown") throw new Error("The cause is unknown");
  return result;
}

const approved = cond("Approved", "True");

describe("explainIssuance", () => {
  it("is null for a Ready Certificate", () => {
    expect(explain({ certificate: cert([cond("Ready", "True")]) })).toBeNull();
  });

  describe("case 1: no request at the target revision", () => {
    it("failed on a recorded failure with Issuing not True", () => {
      const result = explain({
        certificate: cert([cond("Ready", "False"), cond("Issuing", "False", { message: "backing off" })], {
          lastFailureTime: "2026-05-31T23:00:00Z",
        }),
      });
      expect(result).toMatchObject({ step: "Certificate", state: "failed", reported: "backing off" });
      expect(result?.lastFailureTime).toBe("2026-05-31T23:00:00Z");
    });

    it("waiting while Issuing is True, quoting Issuing", () => {
      const result = explain({
        certificate: cert([cond("Ready", "False"), cond("Issuing", "True", { message: "Issuing certificate" })]),
      });
      expect(result).toMatchObject({ step: "Certificate", state: "waiting", reported: "Issuing certificate" });
    });

    it("blocked on Ready=False with no Issuing", () => {
      const result = explain({ certificate: cert([cond("Ready", "False", { message: "no secret" })]) });
      expect(result).toMatchObject({ step: "Certificate", state: "blocked", reported: "no secret" });
    });
  });

  it("case 2: a denied request failed, retry can meet it again", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False")]),
      request: request([cond("Denied", "True", { message: "denied by policy" })]),
    });
    expect(result).toMatchObject({ step: "CertificateRequest", state: "failed", reported: "denied by policy" });
    expect(result?.nextStep).toContain("Delete");
    expect(result?.nextAttempt).toBeUndefined();
  });

  it("case 3: not approved yet waits for approval", () => {
    const result = explain({ certificate: cert([cond("Ready", "False")]), request: request([]) });
    expect(result).toMatchObject({ step: "CertificateRequest", state: "waiting" });
    expect(result?.nextStep).toContain("Approve");
  });

  it("case 4: the request issued but the Certificate is still not Ready", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False"), cond("Issuing", "True", { message: "applying" })], {
        lastFailureTime: "2026-05-31T23:00:00Z",
      }),
      request: request([approved, cond("Ready", "True", { reason: "Issued" })]),
    });
    expect(result).toMatchObject({ step: "Certificate", state: "failed", reported: "applying" });
    expect(result?.nextAttempt).toBeUndefined();
  });

  describe("case 5: the request failed", () => {
    it("failed, quoting its Ready message", () => {
      const result = explain({
        certificate: cert([cond("Ready", "False")]),
        request: request([approved, cond("Ready", "False", { reason: "Failed", message: "signing error" })]),
      });
      expect(result).toMatchObject({ step: "CertificateRequest", state: "failed", reported: "signing error" });
    });

    it("waiting when the failure predates the current Issuing transition", () => {
      const result = explain({
        certificate: cert([
          cond("Ready", "False"),
          cond("Issuing", "True", { lastTransitionTime: "2026-05-31T12:00:00Z" }),
        ]),
        request: request([approved, cond("Ready", "False", { reason: "Failed", message: "old failure" })], {
          failureTime: "2026-05-30T00:00:00Z",
        }),
      });
      expect(result).toMatchObject({ state: "waiting" });
    });
  });

  it("case 6: the issuer is not Ready", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False")]),
      request: request([approved, cond("Ready", "False", { reason: "Pending" })]),
      issuer: { ready: false, readyMessage: "secret not found", selfLink: "/issuer" },
    });
    expect(result).toMatchObject({ step: "Issuer", state: "blocked", reported: "secret not found", link: "/issuer" });
  });

  it("case 7: no Order yet, quoting the request's Ready", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False")]),
      request: request([approved, cond("Ready", "False", { reason: "Pending", message: "waiting for order" })]),
    });
    expect(result).toMatchObject({ step: "CertificateRequest", state: "blocked", reported: "waiting for order" });
  });

  describe("case 8: the Order failed", () => {
    it("quotes its first failed Challenge, even a reason ending in 'state: '", () => {
      const result = explain({
        certificate: cert([cond("Ready", "False")]),
        request: request([approved, cond("Ready", "False", { reason: "Pending" })]),
        order: {
          state: "invalid",
          reason: 'order is in "invalid" state: ',
          selfLink: "/order",
          challenges: [{ state: "invalid", reason: "DNS problem: NXDOMAIN", selfLink: "/challenge" }],
        },
      });
      expect(result).toMatchObject({
        step: "Challenge",
        state: "failed",
        reported: "DNS problem: NXDOMAIN",
        link: "/challenge",
      });
    });

    it("falls back to the Order's reason when no Challenge failed", () => {
      const result = explain({
        certificate: cert([cond("Ready", "False")]),
        request: request([approved, cond("Ready", "False", { reason: "Pending" })]),
        order: { state: "errored", reason: 'order is in "invalid" state: ', selfLink: "/order", challenges: [] },
      });
      expect(result).toMatchObject({ step: "Order", state: "failed", reported: 'order is in "invalid" state: ' });
    });
  });

  it("case 9: a failed Challenge under an Order still in progress", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False")]),
      request: request([approved, cond("Ready", "False", { reason: "Pending" })]),
      order: {
        state: "pending",
        selfLink: "/order",
        challenges: [{ state: "invalid", reason: "propagation failed", selfLink: "/challenge" }],
      },
    });
    expect(result).toMatchObject({ step: "Challenge", state: "failed", reported: "propagation failed" });
    expect(result?.nextStep).toContain("cannot restart");
  });

  it("case 10: a Challenge still being solved", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False")]),
      request: request([approved, cond("Ready", "False", { reason: "Pending" })]),
      order: {
        state: "pending",
        selfLink: "/order",
        challenges: [{ state: "pending", reason: "Waiting for HTTP-01 challenge propagation", selfLink: "/challenge" }],
      },
    });
    expect(result).toMatchObject({
      step: "Challenge",
      state: "blocked",
      reported: "Waiting for HTTP-01 challenge propagation",
    });
  });

  it("case 11: waiting at a pending Order with no challenges", () => {
    const result = explain({
      certificate: cert([cond("Ready", "False")]),
      request: request([approved, cond("Ready", "False", { reason: "Pending" })]),
      order: { state: "pending", selfLink: "/order", challenges: [] },
    });
    expect(result).toMatchObject({ step: "Order", state: "waiting" });
    expect(result?.pointToEvents).toBe(true);
  });
});

describe("explainIssuance with kinds that could not be read", () => {
  const refused = "cannot read (no permission)";
  const failed = "cannot read: etcd timed out";
  const notReady = cert([cond("Ready", "False")]);
  const pendingRequest = request([approved, cond("Ready", "False", { reason: "Pending", message: "waiting" })]);
  const failedRequest = request([approved, cond("Ready", "False", { reason: "Failed", message: "signing error" })]);

  function orderIn(state: string, extra: Partial<OrderFacts> = {}): OrderFacts {
    return { state, selfLink: "/order", challenges: [], ...extra };
  }

  it("does not take the request for missing", () => {
    for (const issuing of ["True", "False"]) {
      const result = explainIssuance(
        {
          certificate: cert([cond("Ready", "False"), cond("Issuing", issuing, { message: "backing off" })], {
            lastFailureTime: "2026-05-31T23:00:00Z",
          }),
          unreadable: { CertificateRequest: refused },
        },
        NOW,
      );
      expect(result).toEqual({
        state: "unknown",
        unread: [{ step: "CertificateRequest", reason: refused }],
        lastFailureTime: "2026-05-31T23:00:00Z",
      });
    }
  });

  it("names only the request, on which the rest of the chain depends", () => {
    const unreadable = { CertificateRequest: refused, Order: refused, Challenge: refused, Issuer: refused };
    expect(explainIssuance({ certificate: notReady, unreadable }, NOW)?.unread).toEqual([
      { step: "CertificateRequest", reason: refused },
    ]);
  });

  it("does not take the Order for missing, and quotes the request with no cause stated", () => {
    for (const req of [pendingRequest, failedRequest]) {
      expect(explainIssuance({ certificate: notReady, request: req, unreadable: { Order: failed } }, NOW)).toEqual({
        state: "unknown",
        unread: [{ step: "Order", reason: failed }],
        reportedBy: "CertificateRequest",
        reported: req === pendingRequest ? "waiting" : "signing error",
      });
    }
  });

  it("misses no Order of an issuer that is not ACME", () => {
    const input = { certificate: notReady, withoutOrder: true, unreadable: { Order: refused } };
    expect(explain({ ...input, request: failedRequest })).toMatchObject({ state: "failed", reported: "signing error" });
    expect(explain({ ...input, request: pendingRequest })).toMatchObject({ state: "blocked", reported: "waiting" });
  });

  it("does not take the Challenge for missing, whether the Order failed or not", () => {
    for (const state of ["invalid", "pending"]) {
      const result = explainIssuance(
        {
          certificate: notReady,
          request: pendingRequest,
          order: orderIn(state, { reason: "see its challenges" }),
          unreadable: { Challenge: refused },
        },
        NOW,
      );
      expect(result).toEqual({
        state: "unknown",
        unread: [{ step: "Challenge", reason: refused }],
        reportedBy: "Order",
        reported: "see its challenges",
      });
    }
  });

  it("does not take the issuer for Ready", () => {
    const base = { certificate: notReady, request: pendingRequest, unreadable: { Issuer: refused } };
    const unread = [{ step: "Issuer", reason: refused }];
    const challenges = [{ state: "pending", selfLink: "/challenge" }];

    expect(explainIssuance(base, NOW)).toMatchObject({ state: "unknown", unread, reported: "waiting" });
    expect(explainIssuance({ ...base, order: orderIn("pending") }, NOW)).toEqual({ state: "unknown", unread });
    expect(explainIssuance({ ...base, order: orderIn("pending", { challenges }) }, NOW)).toEqual({
      state: "unknown",
      unread,
    });
  });

  it("names both the issuer and the Order", () => {
    const unreadable = { Issuer: failed, Order: refused };
    expect(explainIssuance({ certificate: notReady, request: pendingRequest, unreadable }, NOW)?.unread).toEqual([
      { step: "Issuer", reason: failed },
      { step: "Order", reason: refused },
    ]);
  });

  it("keeps what an Order or a Challenge reports, and names the unread issuer next to it", () => {
    const base = { certificate: notReady, request: pendingRequest, unreadable: { Issuer: refused } };
    const unread = [{ step: "Issuer", reason: refused }];
    const challenge = (state: string) => [{ state, reason: "DNS problem", selfLink: "/challenge" }];

    expect(explain({ ...base, order: orderIn("invalid", { challenges: challenge("invalid") }) })).toMatchObject({
      step: "Challenge",
      state: "failed",
      reported: "DNS problem",
      unread,
    });
    expect(explain({ ...base, order: orderIn("pending", { challenges: challenge("invalid") }) })).toMatchObject({
      step: "Challenge",
      state: "failed",
      unread,
    });
    expect(explain({ ...base, order: orderIn("pending", { challenges: challenge("pending") }) })).toMatchObject({
      step: "Challenge",
      state: "blocked",
      unread,
    });
    expect(explain({ ...base, order: orderIn("errored", { reason: "rejected" }) })).toMatchObject({
      step: "Order",
      state: "failed",
      reported: "rejected",
      unread,
    });
  });

  it("gives the usual result when the object is there, whatever could not be read", () => {
    const everything = { CertificateRequest: refused, Order: refused, Challenge: refused, Issuer: refused };
    const input: IssuanceInput = {
      certificate: notReady,
      request: pendingRequest,
      issuer: { ready: true, selfLink: "/issuer" },
      order: orderIn("invalid", { challenges: [{ state: "invalid", reason: "NXDOMAIN", selfLink: "/challenge" }] }),
    };
    expect(explain({ ...input, unreadable: everything })).toEqual(explain(input));

    const denied = request([cond("Denied", "True", { message: "denied by policy" })]);
    expect(explain({ certificate: notReady, request: denied, unreadable: everything })).toEqual(
      explain({ certificate: notReady, request: denied }),
    );
  });
});

describe("nextAttemptAt", () => {
  it("is lastFailureTime + 1h when the attempt count is absent", () => {
    expect(nextAttemptAt(cert([], { lastFailureTime: "2026-06-01T00:00:00Z" }), NOW - 1)).toBe(
      "2026-06-01T01:00:00.000Z",
    );
  });

  it("doubles with each attempt, capped at 32h", () => {
    const base = "2026-06-01T00:00:00Z";
    expect(nextAttemptAt(cert([], { lastFailureTime: base, failedIssuanceAttempts: 3 }), NOW - 1)).toBe(
      "2026-06-01T04:00:00.000Z",
    );
    expect(nextAttemptAt(cert([], { lastFailureTime: base, failedIssuanceAttempts: 10 }), NOW - 1)).toBe(
      "2026-06-02T08:00:00.000Z",
    );
  });

  it("is undefined once the next attempt is in the past", () => {
    expect(
      nextAttemptAt(cert([], { lastFailureTime: "2026-05-01T00:00:00Z", failedIssuanceAttempts: 1 }), NOW),
    ).toBeUndefined();
  });

  it("is undefined with no recorded failure", () => {
    expect(nextAttemptAt(cert([]), NOW)).toBeUndefined();
  });
});
