/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { describe, expect, it } from "vitest";
import {
  buildIssuanceChain,
  type ChainKind,
  type ChainNode,
  type ChainSources,
  type KindSource,
  newestRequest,
} from "./issuance-chain-walk";

function node(kind: ChainKind, uid: string, opts: Partial<ChainNode> = {}): ChainNode {
  return {
    kind,
    uid,
    name: opts.name ?? uid,
    namespace: opts.namespace ?? "a",
    ownerUids: opts.ownerUids ?? [],
    revision: opts.revision,
    selfLink: `/${uid}`,
  };
}

function sources(
  nodes: Partial<Record<ChainKind, ChainNode[]>>,
  overrides: Partial<Record<ChainKind, Partial<KindSource>>> = {},
): ChainSources {
  const make = (k: ChainKind): KindSource => ({ nodes: nodes[k] ?? [], readable: true, served: true, ...overrides[k] });
  return {
    Certificate: make("Certificate"),
    CertificateRequest: make("CertificateRequest"),
    Order: make("Order"),
    Challenge: make("Challenge"),
  };
}

/** Compact rendering of the chain for assertions. */
function shape(steps: ReturnType<typeof buildIssuanceChain>): string[] {
  return steps.map((s) =>
    "unavailable" in s ? `${s.kind}:unavailable` : `${s.kind}:${s.node.uid}${s.current ? "*" : ""}`,
  );
}

// A full chain: Certificate c1 -> newest request r2 -> order o1 -> challenge h1.
const full = {
  Certificate: [node("Certificate", "c1")],
  CertificateRequest: [
    node("CertificateRequest", "r1", { ownerUids: ["c1"], revision: 1 }),
    node("CertificateRequest", "r2", { ownerUids: ["c1"], revision: 2 }),
  ],
  Order: [node("Order", "o1", { ownerUids: ["r2"] })],
  Challenge: [node("Challenge", "h1", { ownerUids: ["o1"] })],
};

describe("newestRequest", () => {
  it("picks the highest numeric revision (10 over 9)", () => {
    const reqs = [
      node("CertificateRequest", "a", { revision: 9 }),
      node("CertificateRequest", "b", { revision: 10 }),
      node("CertificateRequest", "c", { revision: 2 }),
    ];
    expect(newestRequest(reqs)?.uid).toBe("b");
  });
});

describe("buildIssuanceChain", () => {
  it("from the Certificate, follows the newest request down the chain", () => {
    expect(shape(buildIssuanceChain("c1", sources(full)))).toEqual([
      "Certificate:c1*",
      "CertificateRequest:r2",
      "Order:o1",
      "Challenge:h1",
    ]);
  });

  it("from a Challenge, walks up to the Certificate and marks the Challenge current", () => {
    expect(shape(buildIssuanceChain("h1", sources(full)))).toEqual([
      "Certificate:c1",
      "CertificateRequest:r2",
      "Order:o1",
      "Challenge:h1*",
    ]);
  });

  it("from an Order, shows the whole chain with the Order current", () => {
    expect(shape(buildIssuanceChain("o1", sources(full)))).toEqual([
      "Certificate:c1",
      "CertificateRequest:r2",
      "Order:o1*",
      "Challenge:h1",
    ]);
  });

  it("matches owners by uid, not name, so a same-named Certificate elsewhere is excluded", () => {
    const s = sources({
      Certificate: [node("Certificate", "ca", { name: "web" }), node("Certificate", "cb", { name: "web" })],
      CertificateRequest: [
        node("CertificateRequest", "ra", { name: "web-1", ownerUids: ["ca"], revision: 1 }),
        node("CertificateRequest", "rb", { name: "web-1", ownerUids: ["cb"], revision: 1 }),
      ],
    });
    expect(shape(buildIssuanceChain("ca", s))).toEqual(["Certificate:ca*", "CertificateRequest:ra"]);
  });

  it("ends at the request for a non-ACME chain (no Order, no error)", () => {
    const s = sources({
      Certificate: [node("Certificate", "c1")],
      CertificateRequest: [node("CertificateRequest", "r1", { ownerUids: ["c1"], revision: 1 })],
    });
    expect(shape(buildIssuanceChain("c1", s))).toEqual(["Certificate:c1*", "CertificateRequest:r1"]);
  });

  it("shows a step as unavailable when its store failed to load", () => {
    const s = sources(
      {
        Certificate: [node("Certificate", "c1")],
        CertificateRequest: [node("CertificateRequest", "r1", { ownerUids: ["c1"], revision: 1 })],
      },
      { Order: { readable: false } },
    );
    expect(shape(buildIssuanceChain("c1", s))).toEqual([
      "Certificate:c1*",
      "CertificateRequest:r1",
      "Order:unavailable",
    ]);
  });

  it("gives the reason with the step, and shows an object that is there whatever failed", () => {
    const failed = { readable: false, failure: "cannot read (no permission)" };
    const certificate = { Certificate: [node("Certificate", "c1")] };

    expect(buildIssuanceChain("c1", sources(certificate, { CertificateRequest: failed }))[1]).toEqual({
      kind: "CertificateRequest",
      unavailable: true,
      failure: "cannot read (no permission)",
    });
    expect(
      shape(buildIssuanceChain("c1", sources(full, { CertificateRequest: failed, Order: failed, Challenge: failed }))),
    ).toEqual(["Certificate:c1*", "CertificateRequest:r2", "Order:o1", "Challenge:h1"]);
  });

  it("marks an unreadable ancestor when viewing a lower object", () => {
    const s = sources(
      { CertificateRequest: [node("CertificateRequest", "r1", { ownerUids: ["c1"], revision: 1 })] },
      { Certificate: { readable: false } },
    );
    expect(shape(buildIssuanceChain("r1", s))).toEqual(["Certificate:unavailable", "CertificateRequest:r1*"]);
  });

  it("shows a valid Order with no Challenges and no error", () => {
    const s = sources({
      Certificate: [node("Certificate", "c1")],
      CertificateRequest: [node("CertificateRequest", "r1", { ownerUids: ["c1"], revision: 1 })],
      Order: [node("Order", "o1", { ownerUids: ["r1"] })],
    });
    expect(shape(buildIssuanceChain("o1", s))).toEqual(["Certificate:c1", "CertificateRequest:r1", "Order:o1*"]);
  });
});
