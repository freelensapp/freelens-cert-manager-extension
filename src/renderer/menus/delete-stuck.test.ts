/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * The four rows of the "Delete (stuck)" decision, plus the failed-Order read
 * that a Challenge does before its dialog.
 */

import { describe, expect, it } from "vitest";
import {
  isFailedAcmeState,
  orderNameOfChallenge,
  planChallengeStuckDelete,
  planOrderStuckDelete,
} from "./delete-stuck";

import type { Renderer } from "@freelensapp/extensions";

import type { AcmeState } from "../../common/api";

type AnyObj = Renderer.K8sApi.KubeObject;

interface Meta {
  annotations?: Record<string, string>;
  owners?: Array<{ kind: string; name: string }>;
}

function order(state: AcmeState | undefined, meta: Meta = {}, name = "app-1", ns = "team-a"): AnyObj {
  return {
    getName: () => name,
    getNs: () => ns,
    metadata: { annotations: meta.annotations, ownerReferences: meta.owners },
    status: { state },
  } as unknown as AnyObj;
}

function challenge(state: AcmeState | undefined, orderName = "app-1", name = "app-1-0", ns = "team-a"): AnyObj {
  return {
    getName: () => name,
    getNs: () => ns,
    metadata: { ownerReferences: orderName ? [{ kind: "Order", name: orderName }] : [] },
    status: { state },
  } as unknown as AnyObj;
}

const withCertificate: Meta = {
  annotations: { "cert-manager.io/certificate-name": "app" },
  owners: [{ kind: "CertificateRequest", name: "app-1" }],
};

describe("isFailedAcmeState", () => {
  it("is the states cert-manager does not retry on its own", () => {
    expect(isFailedAcmeState("invalid")).toBe(true);
    expect(isFailedAcmeState("expired")).toBe(true);
    expect(isFailedAcmeState("errored")).toBe(true);
    expect(isFailedAcmeState("pending")).toBe(false);
    expect(isFailedAcmeState("processing")).toBe(false);
    expect(isFailedAcmeState("ready")).toBe(false);
    expect(isFailedAcmeState(undefined)).toBe(false);
  });
});

describe("planOrderStuckDelete", () => {
  it("Row 1: a pending or processing Order is recreated — Delete", () => {
    for (const state of ["pending", "processing"] as const) {
      const plan = planOrderStuckDelete(order(state, withCertificate));
      expect(plan.action).toBe("delete");
      expect(plan.labelOk).toBe("Delete");
      expect(plan.lines.join(" ")).toContain("cert-manager creates a new Order");
    }
  });

  it("Row 3: a failed Order owned by a CertificateRequest opens its Certificate", () => {
    const plan = planOrderStuckDelete(order("invalid", withCertificate));
    expect(plan.action).toBe("open-certificate");
    expect(plan.labelOk).toBe("Open Certificate");
    expect(plan.certificate).toEqual({ namespace: "team-a", name: "app" });
    expect(plan.lines.join(" ")).toContain("Deleting it restarts nothing");
    expect(plan.lines.join(" ")).toContain('Force Renew on Certificate "app"');
  });

  it("keeps Delete for a failed Order with no certificate-name annotation", () => {
    const plan = planOrderStuckDelete(order("expired", { owners: [{ kind: "CertificateRequest", name: "app-1" }] }));
    expect(plan.action).toBe("delete");
    expect(plan.certificate).toBeUndefined();
    expect(plan.lines.join(" ")).toContain("nothing recreates this Order");
  });

  it("keeps Delete for a failed Order with no CertificateRequest owner", () => {
    const plan = planOrderStuckDelete(order("errored", { annotations: { "cert-manager.io/certificate-name": "app" } }));
    expect(plan.action).toBe("delete");
    expect(plan.certificate).toBeUndefined();
  });
});

describe("planChallengeStuckDelete", () => {
  it("Row 2: a non-failed Challenge under a working Order is recreated — Delete", () => {
    const plan = planChallengeStuckDelete(challenge("pending"), { order: order("processing", withCertificate) });
    expect(plan.action).toBe("delete");
    expect(plan.labelOk).toBe("Delete");
    expect(plan.lines.join(" ")).toContain("Its Order recreates it");
    expect(plan.lines.join(" ")).toContain("Terminating");
  });

  it("Row 3: a Challenge of a failed Order opens its Certificate", () => {
    const plan = planChallengeStuckDelete(challenge("invalid"), { order: order("invalid", withCertificate) });
    expect(plan.action).toBe("open-certificate");
    expect(plan.labelOk).toBe("Open Certificate");
    expect(plan.certificate).toEqual({ namespace: "team-a", name: "app" });
    expect(plan.lines.join(" ")).toContain('belongs to Order "app-1"');
  });

  it("Row 4: a failed Challenge under an Order still in progress promises no retry", () => {
    const plan = planChallengeStuckDelete(challenge("invalid"), { order: order("pending", withCertificate) });
    expect(plan.action).toBe("delete");
    expect(plan.lines.join(" ")).toContain("does not promise a retry");
    expect(plan.lines.join(" ")).toContain("Terminating");
  });

  it("Row 4: promises no retry when the Challenge names no Order", () => {
    const plan = planChallengeStuckDelete(challenge("pending", ""), null);
    expect(plan.action).toBe("delete");
    expect(plan.lines.join(" ")).toContain("does not promise a retry");
  });

  it("says that nothing recreates the Challenge when its Order is gone", () => {
    for (const state of ["pending", "invalid"] as const) {
      const plan = planChallengeStuckDelete(challenge(state), { gone: "app-1" });
      expect(plan.action).toBe("delete");
      expect(plan.lines.join(" ")).toContain('Its Order "app-1" is gone; nothing recreates the Challenge');
      expect(plan.lines.join(" ")).toContain("Terminating");
    }
  });

  it("gives the reason and promises no retry when the Order could not be read", () => {
    const failure = "cannot read (no permission)";
    const plan = planChallengeStuckDelete(challenge("pending"), { name: "app-1", failure });
    expect(plan.action).toBe("delete");
    expect(plan.lines.join(" ")).toContain('Its Order "app-1": cannot read (no permission).');
    expect(plan.lines.join(" ")).toContain("does not promise a retry");
    expect(plan.lines.join(" ")).not.toContain("recreates");
  });

  it("a Challenge of a failed Order with no certificate keeps Delete", () => {
    const plan = planChallengeStuckDelete(challenge("invalid"), { order: order("invalid", {}) });
    expect(plan.action).toBe("delete");
    expect(plan.certificate).toBeUndefined();
    expect(plan.lines.join(" ")).toContain("nothing recreates it");
  });
});

describe("orderNameOfChallenge", () => {
  it("reads the parent Order's name from the owner references", () => {
    expect(orderNameOfChallenge(challenge("pending", "app-2"))).toBe("app-2");
    expect(orderNameOfChallenge(challenge("pending", ""))).toBeUndefined();
  });
});
