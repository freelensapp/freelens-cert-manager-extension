/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { describe, expect, it, vi } from "vitest";
import { type CertificateCascadeDeps, runCertificateCascadeDelete } from "./certificate-delete-cascade";

const ref = { namespace: "team-a", name: "app", secretName: "app-tls" };

function makeDeps(overrides: Partial<CertificateCascadeDeps> = {}): CertificateCascadeDeps {
  return {
    deleteCertificate: vi.fn<CertificateCascadeDeps["deleteCertificate"]>().mockResolvedValue(),
    deleteSecretResponse: vi
      .fn<CertificateCascadeDeps["deleteSecretResponse"]>()
      .mockResolvedValue({ ok: true, status: 200, statusText: "OK" }),
    notifyError: vi.fn(),
    ...overrides,
  };
}

describe("runCertificateCascadeDelete", () => {
  it("deletes the Certificate then the Secret, with no notification", async () => {
    const deps = makeDeps();

    await runCertificateCascadeDelete(ref, deps);

    expect(deps.deleteCertificate).toHaveBeenCalledTimes(1);
    expect(deps.deleteSecretResponse).toHaveBeenCalledTimes(1);
    expect(deps.notifyError).not.toHaveBeenCalled();
  });

  it("does not touch a Secret when the Certificate names none", async () => {
    const deps = makeDeps();

    await runCertificateCascadeDelete({ namespace: "team-a", name: "app" }, deps);

    expect(deps.deleteCertificate).toHaveBeenCalledTimes(1);
    expect(deps.deleteSecretResponse).not.toHaveBeenCalled();
    expect(deps.notifyError).not.toHaveBeenCalled();
  });

  it("stops and notifies, leaving the Secret, when the Certificate delete is refused", async () => {
    const deps = makeDeps({
      deleteCertificate: vi.fn<CertificateCascadeDeps["deleteCertificate"]>().mockRejectedValue(new Error("forbidden")),
    });

    await runCertificateCascadeDelete(ref, deps);

    expect(deps.deleteSecretResponse).not.toHaveBeenCalled();
    expect(deps.notifyError).toHaveBeenCalledTimes(1);
    expect(deps.notifyError).toHaveBeenCalledWith(expect.stringContaining('Failed to delete Certificate "team-a/app"'));
    expect(deps.notifyError).toHaveBeenCalledWith(expect.stringContaining("forbidden"));
  });

  it("treats a missing Secret (404) as done", async () => {
    const deps = makeDeps({
      deleteSecretResponse: vi
        .fn<CertificateCascadeDeps["deleteSecretResponse"]>()
        .mockResolvedValue({ ok: false, status: 404, statusText: "Not Found" }),
    });

    await runCertificateCascadeDelete(ref, deps);

    expect(deps.notifyError).not.toHaveBeenCalled();
  });

  it("notifies that only the Certificate was deleted when the Secret delete is refused", async () => {
    const deps = makeDeps({
      deleteSecretResponse: vi
        .fn<CertificateCascadeDeps["deleteSecretResponse"]>()
        .mockResolvedValue({ ok: false, status: 403, statusText: "Forbidden" }),
    });

    await runCertificateCascadeDelete(ref, deps);

    expect(deps.notifyError).toHaveBeenCalledTimes(1);
    expect(deps.notifyError).toHaveBeenCalledWith(
      expect.stringContaining('its Secret "app-tls" was not deleted (HTTP 403 Forbidden)'),
    );
  });

  it("shows the Kubernetes Status message instead of an empty HTTP/2 statusText", async () => {
    const deps = makeDeps({
      deleteSecretResponse: vi.fn<CertificateCascadeDeps["deleteSecretResponse"]>().mockResolvedValue({
        ok: false,
        status: 422,
        statusText: "",
        message: "admission webhook denied the request: secrets may not be deleted",
      }),
    });

    await runCertificateCascadeDelete(ref, deps);

    expect(deps.notifyError).toHaveBeenCalledWith(
      expect.stringContaining('its Secret "app-tls" was not deleted: admission webhook denied the request'),
    );
    expect(deps.notifyError).not.toHaveBeenCalledWith(expect.stringContaining("(HTTP 422 )"));
  });

  it("notifies when the Secret delete request itself throws", async () => {
    const deps = makeDeps({
      deleteSecretResponse: vi
        .fn<CertificateCascadeDeps["deleteSecretResponse"]>()
        .mockRejectedValue(new Error("network down")),
    });

    await runCertificateCascadeDelete(ref, deps);

    expect(deps.notifyError).toHaveBeenCalledWith(expect.stringContaining('its Secret "app-tls" was not deleted'));
    expect(deps.notifyError).toHaveBeenCalledWith(expect.stringContaining("network down"));
  });
});
