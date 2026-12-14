import { describe, expect, it } from "vitest";
import {
  getCertReqSpec,
  getCertSpec,
  getCertStatus,
  getClusterIssuerType,
  getIssuerType,
  isCertReady,
  isCertReqApproved,
  isCertReqDenied,
  isCertReqReady,
  isClusterIssuerReady,
  isIssuerReady,
} from "./accessors";
import {
  CertificateRequest,
  type CertificateRequestSpec,
  type CertificateRequestStatus,
} from "./certificate-request-v1";
import { Certificate, type CertificateSpec, type CertificateStatus } from "./certificate-v1";
import { ClusterIssuer, type ClusterIssuerSpec, type ClusterIssuerStatus } from "./cluster-issuer-v1";
import { Issuer, type IssuerSpec, type IssuerStatus } from "./issuer-v1";

const metadata = { name: "test", namespace: "default", uid: "1", resourceVersion: "1", selfLink: "" };

const certSpec: CertificateSpec = {
  secretName: "my-cert-tls",
  commonName: "example.com",
  dnsNames: ["example.com", "www.example.com"],
  issuerRef: { name: "letsencrypt", kind: "ClusterIssuer" },
  duration: "2160h",
  renewBefore: "360h",
};

function certificate(status?: CertificateStatus, spec: CertificateSpec = certSpec): Certificate {
  return new Certificate({ apiVersion: "cert-manager.io/v1", kind: "Certificate", metadata, spec, status });
}

const certReqSpec: CertificateRequestSpec = {
  request: "",
  issuerRef: { name: "letsencrypt", kind: "ClusterIssuer" },
  duration: "2160h",
  isCA: false,
  usages: ["digital signature", "key encipherment"],
};

function certificateRequest(status?: CertificateRequestStatus): CertificateRequest {
  return new CertificateRequest({
    apiVersion: "cert-manager.io/v1",
    kind: "CertificateRequest",
    metadata,
    spec: certReqSpec,
    status,
  });
}

function issuer(spec: IssuerSpec = {}, status?: IssuerStatus): Issuer {
  return new Issuer({ apiVersion: "cert-manager.io/v1", kind: "Issuer", metadata, spec, status });
}

function clusterIssuer(spec: ClusterIssuerSpec = {}, status?: ClusterIssuerStatus): ClusterIssuer {
  return new ClusterIssuer({ apiVersion: "cert-manager.io/v1", kind: "ClusterIssuer", metadata, spec, status });
}

const ready = { type: "Ready", status: "True", message: "Certificate is up to date and has not expired" };
const notReady = { type: "Ready", status: "False", message: "Waiting for DNS" };

describe("Certificate accessors", () => {
  it("returns the spec and the status of the object", () => {
    const status = { notAfter: "2026-12-01T00:00:00Z", conditions: [ready] };
    const cert = certificate(status);

    expect(getCertSpec(cert)).toEqual(certSpec);
    expect(getCertStatus(cert)).toEqual(status);
  });

  it("returns an empty status when the object has none", () => {
    expect(getCertStatus(certificate())).toEqual({});
  });

  it("is ready when the Ready condition is True", () => {
    expect(isCertReady(certificate({ conditions: [ready] }))).toBe(true);
  });

  it("is not ready when the Ready condition is False", () => {
    expect(isCertReady(certificate({ conditions: [notReady] }))).toBe(false);
  });

  it("is not ready without conditions", () => {
    expect(isCertReady(certificate({ conditions: [] }))).toBe(false);
  });

  it("is not ready without a status", () => {
    expect(isCertReady(certificate())).toBe(false);
  });
});

describe("CertificateRequest accessors", () => {
  it("returns the spec of the object", () => {
    expect(getCertReqSpec(certificateRequest())).toEqual(certReqSpec);
  });

  it("is ready when the Ready condition is True", () => {
    expect(isCertReqReady(certificateRequest({ conditions: [ready] }))).toBe(true);
  });

  it("is not ready when the Ready condition is False", () => {
    expect(isCertReqReady(certificateRequest({ conditions: [notReady] }))).toBe(false);
  });

  it("is not ready without conditions", () => {
    expect(isCertReqReady(certificateRequest({ conditions: [] }))).toBe(false);
  });

  it("is neither denied nor approved without those conditions", () => {
    const cr = certificateRequest({ conditions: [ready] });

    expect(isCertReqDenied(cr)).toBe(false);
    expect(isCertReqApproved(cr)).toBe(false);
  });

  it("is denied when the Denied condition is True", () => {
    const cr = certificateRequest({ conditions: [{ type: "Denied", status: "True", message: "Denied by policy" }] });

    expect(isCertReqDenied(cr)).toBe(true);
  });

  it("is approved when the Approved condition is True", () => {
    const cr = certificateRequest({ conditions: [{ type: "Approved", status: "True", message: "Approved" }] });

    expect(isCertReqApproved(cr)).toBe(true);
  });
});

describe("Issuer accessors", () => {
  it("is ready when the Ready condition is True", () => {
    expect(isIssuerReady(issuer({}, { conditions: [ready] }))).toBe(true);
  });

  it("is not ready when the Ready condition is False", () => {
    expect(isIssuerReady(issuer({}, { conditions: [notReady] }))).toBe(false);
  });

  it("is not ready without conditions", () => {
    expect(isIssuerReady(issuer())).toBe(false);
  });

  it.each([
    [{ acme: { server: "", privateKeySecretRef: { name: "" } } }, "ACME"],
    [{ ca: { secretName: "" } }, "CA"],
    [{ selfSigned: {} }, "SelfSigned"],
    [{ vault: { server: "", path: "" } }, "Vault"],
    [{ venafi: { zone: "" } }, "Venafi"],
    [{}, "Unknown"],
  ] satisfies Array<[IssuerSpec, string]>)("detects the type of %o as %s", (spec, type) => {
    expect(getIssuerType(issuer(spec))).toBe(type);
  });
});

describe("ClusterIssuer accessors", () => {
  it("is ready when the Ready condition is True", () => {
    expect(isClusterIssuerReady(clusterIssuer({}, { conditions: [ready] }))).toBe(true);
  });

  it("is not ready without conditions", () => {
    expect(isClusterIssuerReady(clusterIssuer())).toBe(false);
  });

  it("detects the type from the spec", () => {
    expect(getClusterIssuerType(clusterIssuer({ selfSigned: {} }))).toBe("SelfSigned");
    expect(getClusterIssuerType(clusterIssuer())).toBe("Unknown");
  });
});
