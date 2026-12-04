/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { describe, expect, it } from "vitest";
import {
  approveSignerReviews,
  certificateDeleteReview,
  challengeDeleteReview,
  clusterIssuerCreateReview,
  editYamlReview,
  forceRenewReview,
  orderDeleteReview,
} from "./access-reviews";

import type { Renderer } from "@freelensapp/extensions";

type AnyObj = Renderer.K8sApi.KubeObject;

function obj(kind: string, name: string, ns: string | undefined, spec?: unknown): AnyObj {
  return {
    kind,
    getName: () => name,
    getNs: () => ns,
    spec,
  } as unknown as AnyObj;
}

describe("review builders", () => {
  it("forceRenewReview targets certificates/status update", () => {
    expect(forceRenewReview(obj("Certificate", "app", "team-a"))).toEqual({
      group: "cert-manager.io",
      resource: "certificates",
      subresource: "status",
      verb: "update",
      namespace: "team-a",
      name: "app",
    });
  });

  it("certificateDeleteReview targets a delete on certificates", () => {
    expect(certificateDeleteReview(obj("Certificate", "app", "team-a"))).toMatchObject({
      resource: "certificates",
      verb: "delete",
      namespace: "team-a",
      name: "app",
    });
  });

  it("orderDeleteReview and challengeDeleteReview use the acme group", () => {
    expect(orderDeleteReview(obj("Order", "app-1", "team-a"))).toMatchObject({
      group: "acme.cert-manager.io",
      resource: "orders",
      verb: "delete",
    });
    expect(challengeDeleteReview(obj("Challenge", "app-1-0", "team-a"))).toMatchObject({
      group: "acme.cert-manager.io",
      resource: "challenges",
      verb: "delete",
    });
  });

  it("clusterIssuerCreateReview is a cluster-scoped create", () => {
    const review = clusterIssuerCreateReview();
    expect(review).toMatchObject({ group: "cert-manager.io", resource: "clusterissuers", verb: "create" });
    expect(review.namespace).toBeUndefined();
    expect(review.name).toBeUndefined();
  });

  describe("editYamlReview", () => {
    it("maps each kind to its group, resource and scope", () => {
      expect(editYamlReview(obj("Order", "app-1", "team-a"))).toEqual({
        group: "acme.cert-manager.io",
        resource: "orders",
        verb: "update",
        namespace: "team-a",
        name: "app-1",
      });
    });

    it("omits the namespace for the cluster-scoped ClusterIssuer", () => {
      const review = editYamlReview(obj("ClusterIssuer", "ca", undefined));
      expect(review).toMatchObject({ resource: "clusterissuers", verb: "update", name: "ca" });
      expect(review?.namespace).toBeUndefined();
    });

    it("returns null for an unknown kind", () => {
      expect(editYamlReview(obj("ConfigMap", "cm", "team-a"))).toBeNull();
    });
  });

  describe("approveSignerReviews", () => {
    it("builds the namespaced issuer signer name and its wildcard", () => {
      const reviews = approveSignerReviews(
        obj("CertificateRequest", "app-1", "team-a", { issuerRef: { name: "ca", kind: "Issuer" } }),
      );
      expect(reviews).toEqual([
        { group: "cert-manager.io", resource: "signers", verb: "approve", name: "issuers.cert-manager.io/team-a.ca" },
        { group: "cert-manager.io", resource: "signers", verb: "approve", name: "issuers.cert-manager.io/*" },
      ]);
    });

    it("builds the cluster-scoped signer name for a ClusterIssuer", () => {
      const reviews = approveSignerReviews(
        obj("CertificateRequest", "app-1", "team-a", { issuerRef: { name: "ca", kind: "ClusterIssuer" } }),
      );
      expect(reviews?.map((r) => r.name)).toEqual([
        "clusterissuers.cert-manager.io/ca",
        "clusterissuers.cert-manager.io/*",
      ]);
    });

    it("treats an empty kind as Issuer", () => {
      const reviews = approveSignerReviews(
        obj("CertificateRequest", "app-1", "team-a", { issuerRef: { name: "ca", kind: "" } }),
      );
      expect(reviews?.[0]?.name).toBe("issuers.cert-manager.io/team-a.ca");
    });

    it("skips a non cert-manager issuer group (not gated)", () => {
      expect(
        approveSignerReviews(
          obj("CertificateRequest", "app-1", "team-a", {
            issuerRef: { name: "x", kind: "Issuer", group: "awspca.cert-manager.io" },
          }),
        ),
      ).toBeNull();
    });

    it("returns null when there is no issuerRef", () => {
      expect(approveSignerReviews(obj("CertificateRequest", "app-1", "team-a", {}))).toBeNull();
    });
  });
});
