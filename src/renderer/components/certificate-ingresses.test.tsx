// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore, kubeObject } from "../../../test/kube-object-store";
import { aborted, failedWith, forbidden, noAnswer } from "../../../test/request-errors";
import { CertificateIngresses } from "./certificate-ingresses";

function ingress(name: string, secretName?: string, namespace = "team-a") {
  return kubeObject({ metadata: { name, namespace }, spec: secretName ? { tls: [{ secretName }] } : {} });
}

describe("CertificateIngresses", () => {
  let container: HTMLDivElement;
  let root: Root;
  let store: FakeStore;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    store = new FakeStore();
    vi.spyOn(Renderer.K8sApi, "ingressStore", "get").mockReturnValue(store as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  async function render() {
    await act(async () => {
      root.render(
        <StrictMode>
          <CertificateIngresses secretName="web-tls" namespace="team-a" />
        </StrictMode>,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  function value(): string | null {
    return container.querySelector(".DrawerItem .value")?.textContent ?? null;
  }

  it("names the Ingresses of the namespace that serve the Secret", async () => {
    store.items.replace([ingress("elsewhere", "web-tls", "team-b")]);
    store.list.mockResolvedValue([
      ingress("web", "web-tls"),
      ingress("api", "web-tls"),
      ingress("other", "x"),
      ingress("plain"),
    ]);

    await render();

    expect(value()).toBe("web, api");
    expect(store.subscribe).not.toHaveBeenCalled();
  });

  it("shows no row for an empty list, or one without a match", async () => {
    await render();
    expect(container.firstElementChild).toBeNull();

    store.list.mockResolvedValue([ingress("other", "x")]);
    await act(async () => {
      await store.loadAll({ namespaces: ["team-a"], onLoadFailure: () => {} });
    });
    expect(container.firstElementChild).toBeNull();
  });

  it.each([
    ["a 403", forbidden(), "cannot read (no permission)"],
    ["a 404", failedWith(404, "not found"), "cannot read: not found"],
    ["a 500", failedWith(500, "etcd timed out"), "cannot read: etcd timed out"],
    ["an error without a status code", noAnswer(), "cannot read: Failed to fetch"],
  ])("gives the reason for %s, and keeps the Ingresses of other namespaces in the store", async (_n, error, text) => {
    const elsewhere = ingress("elsewhere", "web-tls", "team-b");

    store.items.replace([elsewhere]);
    store.list.mockRejectedValue(error);

    await render();

    expect(value()).toBe(text);
    expect(store.items.slice()).toEqual([elsewhere]);
  });

  it("names an Ingress that is in the store although another namespace could not be read", async () => {
    store.list.mockImplementation((ns) =>
      ns === "team-a" ? Promise.resolve([ingress("web", "web-tls")]) : Promise.reject(forbidden()),
    );
    await render();
    await act(async () => {
      await store.loadAll({ namespaces: ["team-a", "team-b"], onLoadFailure: () => {} });
    });

    expect(store.loadErrors).toHaveLength(1);
    expect(value()).toBe("web");
  });

  it("aborts its load when it goes, which is no failure", async () => {
    store.list.mockImplementation(
      (_ns, signal) => new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(aborted()))),
    );

    await render();
    expect(container.firstElementChild).toBeNull();

    await act(async () => {
      root.render(null);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Both loads of StrictMode, each with a signal of its own.
    expect(store.list.mock.calls.map(([, signal]) => signal?.aborted)).toEqual([true, true]);
    expect(store.loadErrors).toEqual([]);
  });

  it("follows the store when a later load changes it", async () => {
    store.list.mockRejectedValue(forbidden());
    await render();
    expect(value()).toBe("cannot read (no permission)");

    store.list.mockResolvedValue([ingress("web", "web-tls")]);
    await act(async () => {
      await store.loadAll({ namespaces: ["team-a"], onLoadFailure: () => {} });
    });
    expect(value()).toBe("web");
  });
});
