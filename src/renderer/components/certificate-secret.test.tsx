// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 * Co-Author: Claude Opus 5.5 <noreply@anthropic.com>
 *
 * Covers the issue #8 behaviour of CertificateSecret:
 * - reads the Secret by name with `secretsApi.get`;
 * - re-reads when `revision` changes, not when it stays the same;
 * - a late reply from a superseded read never overwrites a newer one;
 * - a Secret that does not exist renders nothing, and a failed read its reason.
 *
 * The stub of `SecretCertificates` renders the `key=value` pairs of the data
 * it gets, so the tests see which data the component passed.
 */

import { Renderer } from "@freelensapp/extensions";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aborted, failedWith, forbidden, noAnswer } from "../../../test/request-errors";
import { CertificateSecret } from "./certificate-secret";

type SecretLike = Awaited<ReturnType<typeof Renderer.K8sApi.secretsApi.get>>;

const getMock = vi.mocked(Renderer.K8sApi.secretsApi.get);

function secretWith(data: Record<string, string> | undefined): SecretLike {
  return { data } as unknown as SecretLike;
}

const dataA = { "tls.crt": "Y2VydC1h", "tls.key": "a2V5LWE=" };
const dataB = { "tls.crt": "Y2VydC1i", "ca.crt": "Y2EtYg==" };

describe("CertificateSecret", () => {
  let container: HTMLDivElement;
  let root: Root;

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

  async function render(revision: number | undefined, secretName = "example-tls") {
    await act(async () => {
      root.render(<CertificateSecret secretName={secretName} namespace="team-a" revision={revision} />);
    });
    await flush();
  }

  /** Let the `secretsApi.get` promise chain settle and React flush its effects. */
  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  /** The `key=value` pairs of the data passed to `SecretCertificates`, or null when it is not rendered. */
  function passedData(): string[] | null {
    const section = container.querySelector(".SecretCertificates");
    if (!section) return null;
    return Array.from(section.querySelectorAll("[data-key]"), (entry) => entry.textContent ?? "");
  }

  it("reads the Secret by name and passes its data to SecretCertificates", async () => {
    getMock.mockResolvedValue(secretWith(dataA));

    await render(1);

    expect(getMock).toHaveBeenCalledWith({ name: "example-tls", namespace: "team-a" });
    expect(passedData()).toEqual(["tls.crt=Y2VydC1h", "tls.key=a2V5LWE="]);
  });

  it("passes empty data for a Secret without data", async () => {
    getMock.mockResolvedValue(secretWith(undefined));

    await render(1);

    expect(passedData()).toEqual([]);
  });

  it("does not read again when the revision is unchanged", async () => {
    getMock.mockResolvedValue(secretWith(dataA));

    await render(1);
    expect(getMock).toHaveBeenCalledTimes(1);

    await render(1);
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it("reads again and passes the new data when the revision changes", async () => {
    getMock.mockResolvedValueOnce(secretWith(dataA)).mockResolvedValueOnce(secretWith(dataB));

    await render(1);
    expect(passedData()).toEqual(["tls.crt=Y2VydC1h", "tls.key=a2V5LWE="]);

    await render(2);
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(passedData()).toEqual(["tls.crt=Y2VydC1i", "ca.crt=Y2EtYg=="]);
  });

  it("ignores a late reply from a read superseded by a newer revision", async () => {
    let resolveFirst!: (value: SecretLike) => void;
    const firstReply = new Promise<SecretLike>((resolve) => {
      resolveFirst = resolve;
    });
    getMock.mockReturnValueOnce(firstReply).mockResolvedValueOnce(secretWith(dataB));

    // revision 1 is still in flight when revision 2 arrives and resolves.
    await act(async () => {
      root.render(<CertificateSecret secretName="example-tls" namespace="team-a" revision={1} />);
    });
    await render(2);
    expect(passedData()).toEqual(["tls.crt=Y2VydC1i", "ca.crt=Y2EtYg=="]);

    // The stale revision-1 reply lands last; it must not overwrite revision 2.
    resolveFirst(secretWith(dataA));
    await flush();

    expect(passedData()).toEqual(["tls.crt=Y2VydC1i", "ca.crt=Y2EtYg=="]);
  });

  it("shows nothing of another Secret while the Secret of a new name is read", async () => {
    let resolveSecond!: (value: SecretLike) => void;
    const secondReply = new Promise<SecretLike>((resolve) => {
      resolveSecond = resolve;
    });
    getMock.mockResolvedValueOnce(secretWith(dataA)).mockReturnValueOnce(secondReply);

    await render(1);
    expect(passedData()).toEqual(["tls.crt=Y2VydC1h", "tls.key=a2V5LWE="]);

    await render(1, "other-tls");
    expect(getMock).toHaveBeenLastCalledWith({ name: "other-tls", namespace: "team-a" });
    expect(passedData()).toBeNull();

    resolveSecond(secretWith(dataB));
    await flush();
    expect(passedData()).toEqual(["tls.crt=Y2VydC1i", "ca.crt=Y2EtYg=="]);
  });

  /** The reason under the title "Certificates", or null without one. */
  function failure(): string | null {
    if (container.querySelector(".DrawerTitle")?.textContent !== "Certificates") return null;
    return container.querySelector(".DrawerItem .value")?.textContent ?? null;
  }

  it.each([
    ["a 403", forbidden(), "cannot read (no permission)"],
    ["a 500", failedWith(500, "etcd timed out"), "cannot read: etcd timed out"],
    ["an error without a status code", noAnswer(), "cannot read: Failed to fetch"],
    ["an aborted request", aborted(), "cannot read: The operation was aborted."],
  ])("gives the reason under the title of the section for %s", async (_name, error, text) => {
    getMock.mockRejectedValue(error);

    await render(1);

    expect(failure()).toBe(text);
    expect(passedData()).toBeNull();
  });

  it("renders nothing for a Secret that does not exist", async () => {
    getMock.mockRejectedValue(failedWith(404, 'secrets "example-tls" not found'));
    await render(1);
    expect(container.firstElementChild).toBeNull();

    getMock.mockResolvedValue(null);
    await render(2);
    expect(container.firstElementChild).toBeNull();
  });

  it("keeps the failure until the read of a new revision answers, then shows what it read", async () => {
    let resolveSecond!: (value: SecretLike) => void;
    const secondReply = new Promise<SecretLike>((resolve) => {
      resolveSecond = resolve;
    });
    getMock.mockRejectedValueOnce(forbidden()).mockReturnValueOnce(secondReply);

    await render(1);
    await render(2);
    expect(failure()).toBe("cannot read (no permission)");

    resolveSecond(secretWith(dataA));
    await flush();
    expect(failure()).toBeNull();
    expect(passedData()).toEqual(["tls.crt=Y2VydC1h", "tls.key=a2V5LWE="]);
  });

  it("replaces the certificates when the read of a new revision fails", async () => {
    getMock.mockResolvedValueOnce(secretWith(dataA)).mockRejectedValueOnce(failedWith(500, "etcd timed out"));

    await render(1);
    await render(2);

    expect(passedData()).toBeNull();
    expect(failure()).toBe("cannot read: etcd timed out");
  });

  it("ignores a late failure of a read superseded by a newer revision", async () => {
    let rejectFirst!: (error: unknown) => void;
    const firstReply = new Promise<SecretLike>((_resolve, reject) => {
      rejectFirst = reject;
    });
    getMock.mockReturnValueOnce(firstReply).mockResolvedValueOnce(secretWith(dataB));

    await render(1);
    await render(2);
    rejectFirst(forbidden());
    await flush();

    expect(failure()).toBeNull();
    expect(passedData()).toEqual(["tls.crt=Y2VydC1i", "ca.crt=Y2EtYg=="]);
  });

  it("shows no failure of another Secret while the Secret of a new name is read", async () => {
    getMock.mockRejectedValueOnce(forbidden()).mockReturnValueOnce(new Promise<SecretLike>(() => {}));

    await render(1);
    expect(failure()).toBe("cannot read (no permission)");

    await render(1, "other-tls");
    expect(container.firstElementChild).toBeNull();
  });
});
