/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { describe, expect, it } from "vitest";
import {
  certificateSearch,
  certificateSort,
  certMatchesTile,
  challengeSearch,
  expiryDays,
  notAfterSortKey,
  orderSearch,
  searchFields,
} from "./list-filters";

import type { Renderer } from "@freelensapp/extensions";

type AnyObj = Renderer.K8sApi.KubeObject;

const NOW = Date.parse("2026-06-01T00:00:00Z");
const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString();

function cert(opts: { ready?: boolean; notAfter?: string; spec?: unknown } = {}): AnyObj {
  return {
    getName: () => "app",
    getNs: () => "team-a",
    spec: opts.spec,
    status: {
      notAfter: opts.notAfter,
      conditions: opts.ready === undefined ? undefined : [{ type: "Ready", status: opts.ready ? "True" : "False" }],
    },
  } as unknown as AnyObj;
}

describe("expiryDays", () => {
  it("is null for a missing or unparseable date", () => {
    expect(expiryDays(undefined, NOW)).toBeNull();
    expect(expiryDays("not-a-date", NOW)).toBeNull();
  });
  it("is negative in the past and positive in the future", () => {
    expect(expiryDays(iso(-2), NOW)).toBe(-2);
    expect(expiryDays(iso(10), NOW)).toBe(10);
  });
});

describe("notAfterSortKey", () => {
  it("sorts a missing or unparseable date last (ascending)", () => {
    expect(notAfterSortKey(undefined)).toBe(Number.MAX_SAFE_INTEGER);
    expect(notAfterSortKey("nope")).toBe(Number.MAX_SAFE_INTEGER);
  });
  it("is the parsed time otherwise", () => {
    expect(notAfterSortKey(iso(5))).toBe(NOW + 5 * DAY);
  });
  it("orders expired, soonest, latest, then missing", () => {
    const keys = [iso(-1), iso(3), iso(100), undefined].map(notAfterSortKey);
    expect([...keys].sort((a, b) => a - b)).toEqual(keys);
  });
});

describe("certMatchesTile", () => {
  it("total matches everything", () => {
    expect(certMatchesTile(cert(), "total", NOW)).toBe(true);
  });
  it("ready and notReady split on the Ready condition", () => {
    expect(certMatchesTile(cert({ ready: true }), "ready", NOW)).toBe(true);
    expect(certMatchesTile(cert({ ready: true }), "notReady", NOW)).toBe(false);
    expect(certMatchesTile(cert({ ready: false }), "notReady", NOW)).toBe(true);
  });
  it("expiring is [0, 30) days and expired is below 0", () => {
    expect(certMatchesTile(cert({ notAfter: iso(0) }), "expiring", NOW)).toBe(true);
    expect(certMatchesTile(cert({ notAfter: iso(29) }), "expiring", NOW)).toBe(true);
    expect(certMatchesTile(cert({ notAfter: iso(30) }), "expiring", NOW)).toBe(false);
    expect(certMatchesTile(cert({ notAfter: iso(-1) }), "expired", NOW)).toBe(true);
    expect(certMatchesTile(cert({ notAfter: iso(-1) }), "expiring", NOW)).toBe(false);
  });
  it("a cert with no notAfter is neither expiring nor expired", () => {
    expect(certMatchesTile(cert(), "expiring", NOW)).toBe(false);
    expect(certMatchesTile(cert(), "expired", NOW)).toBe(false);
  });
});

describe("search and sort with no status or spec", () => {
  it("certificateSearch returns a non-throwing array", () => {
    expect(certificateSearch(cert())).toBeInstanceOf(Array);
    expect(certificateSearch(cert({ spec: { secretName: "s", dnsNames: ["a.example.com"] } }))).toContain(
      "a.example.com",
    );
  });
  it("orderSearch and challengeSearch tolerate a missing spec/status", () => {
    const bare = { getName: () => "x", getNs: () => "n" } as unknown as AnyObj;
    expect(() => orderSearch(bare)).not.toThrow();
    expect(() => challengeSearch(bare)).not.toThrow();
  });
  it("certificate sort keys never return undefined or NaN", () => {
    const bare = cert();
    expect(certificateSort.secret(bare)).toBe("");
    expect(certificateSort.ready(bare)).toBe(0);
    expect(certificateSort.validity(bare)).toBe(Number.MAX_SAFE_INTEGER);
    expect(certificateSort.namespace(bare)).toBe("team-a");
  });
});

describe("searchFields", () => {
  function withSearchFields(fields: (string | undefined)[]): AnyObj {
    return { getSearchFields: () => fields } as unknown as AnyObj;
  }

  it("drops undefined from getSearchFields() (e.g. a ClusterIssuer's namespace)", () => {
    // A ClusterIssuer is cluster-scoped, so getSearchFields() holds an undefined namespace.
    const result = searchFields(withSearchFields(["name=ca-issuer", undefined]), ["SelfSigned"]);
    expect(result).toEqual(["name=ca-issuer", "SelfSigned"]);
    expect(result).not.toContain(undefined);
    expect(result.join(" ")).not.toContain("undefined");
  });

  it("drops a missing extra field, so a search for 'fin' never matches 'undefined'", () => {
    // A Certificate with no common name: its extra search includes undefined.
    const result = searchFields(withSearchFields(["name=web"]), ["web-tls", undefined, "Issuer/ca"]);
    expect(result).toEqual(["name=web", "web-tls", "Issuer/ca"]);
    expect(result.some((f) => f.includes("fin"))).toBe(false);
  });
});
