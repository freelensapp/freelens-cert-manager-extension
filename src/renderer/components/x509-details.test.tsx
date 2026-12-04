// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Covers the issue #8 behaviour of X509Details:
 * - reads the Secret by name with `secretsApi.get`;
 * - re-reads when `revision` changes, not when it stays the same;
 * - a late reply from a superseded read never overwrites a newer one;
 * - a refused read leaves no X.509 section.
 */

// @peculiar/x509 loads tsyringe, which needs the Reflect polyfill at import;
// the renderer entry imports it first for the same reason.
import "reflect-metadata";
import { Renderer } from "@freelensapp/extensions";
import * as x509 from "@peculiar/x509";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { X509Details } from "./x509-details";

type SecretLike = Awaited<ReturnType<typeof Renderer.K8sApi.secretsApi.get>>;

const webCrypto = globalThis.crypto;
const getMock = vi.mocked(Renderer.K8sApi.secretsApi.get);

/** A self-signed cert as the base64(PEM) a cert-manager Secret holds in `tls.crt`. */
async function makeCert(commonName: string): Promise<{ b64: string; fingerprint: string }> {
  const alg: EcKeyGenParams & { hash: string } = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const keys = await webCrypto.subtle.generateKey(alg, false, ["sign", "verify"]);
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: "01",
    name: `CN=${commonName}`,
    notBefore: new Date("2024-01-01T00:00:00Z"),
    notAfter: new Date("2034-01-01T00:00:00Z"),
    signingAlgorithm: alg,
    keys,
  });
  const b64 = btoa(cert.toString("pem"));
  const hash = await webCrypto.subtle.digest("SHA-256", cert.rawData);
  const fingerprint = Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join(":")
    .toUpperCase();
  return { b64, fingerprint };
}

function secretWith(tlsCrt: string): SecretLike {
  return { data: { "tls.crt": tlsCrt } } as unknown as SecretLike;
}

let certA: { b64: string; fingerprint: string };
let certB: { b64: string; fingerprint: string };

describe("X509Details", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    x509.cryptoProvider.set(webCrypto);
    certA = await makeCert("a.example.com");
    certB = await makeCert("b.example.com");
  });

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    getMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function render(revision: number | undefined) {
    await act(async () => {
      root.render(<X509Details secretName="example-tls" namespace="team-a" revision={revision} />);
    });
    await flush();
  }

  /** Let the `secretsApi.get` promise chain settle and React flush its effects. */
  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("reads the Secret by name and shows its fingerprint", async () => {
    getMock.mockResolvedValue(secretWith(certA.b64));

    await render(1);

    expect(getMock).toHaveBeenCalledWith({ name: "example-tls", namespace: "team-a" });
    expect(container.textContent).toContain("X.509 Details");
    expect(container.textContent).toContain(certA.fingerprint);
  });

  it("does not read again when the revision is unchanged", async () => {
    getMock.mockResolvedValue(secretWith(certA.b64));

    await render(1);
    expect(getMock).toHaveBeenCalledTimes(1);

    await render(1);
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it("reads again and updates the fingerprint when the revision changes", async () => {
    getMock.mockResolvedValueOnce(secretWith(certA.b64)).mockResolvedValueOnce(secretWith(certB.b64));

    await render(1);
    expect(container.textContent).toContain(certA.fingerprint);

    await render(2);
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(certB.fingerprint);
    expect(container.textContent).not.toContain(certA.fingerprint);
  });

  it("ignores a late reply from a read superseded by a newer revision", async () => {
    let resolveFirst!: (value: SecretLike) => void;
    const firstReply = new Promise<SecretLike>((resolve) => {
      resolveFirst = resolve;
    });
    getMock.mockReturnValueOnce(firstReply).mockResolvedValueOnce(secretWith(certB.b64));

    // revision 1 is still in flight when revision 2 arrives and resolves.
    await act(async () => {
      root.render(<X509Details secretName="example-tls" namespace="team-a" revision={1} />);
    });
    await render(2);
    expect(container.textContent).toContain(certB.fingerprint);

    // The stale revision-1 reply lands last; it must not overwrite revision 2.
    resolveFirst(secretWith(certA.b64));
    await flush();

    expect(container.textContent).toContain(certB.fingerprint);
    expect(container.textContent).not.toContain(certA.fingerprint);
  });

  it("shows no X.509 section when the read is refused", async () => {
    getMock.mockRejectedValue(new Error("secrets is forbidden"));

    await render(1);

    expect(getMock).toHaveBeenCalledWith({ name: "example-tls", namespace: "team-a" });
    expect(container.textContent).not.toContain("X.509 Details");
    expect(container.firstElementChild).toBeNull();
  });
});
