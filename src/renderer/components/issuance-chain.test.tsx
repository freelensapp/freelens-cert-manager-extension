// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 *
 * The Issuance section over stores whose loads are refused, fail, are aborted
 * or find nothing.
 */

import { Renderer } from "@freelensapp/extensions";
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeObject, FakeStore, kubeObject } from "../../../test/kube-object-store";
import { aborted, failedWith, forbidden, noAnswer } from "../../../test/request-errors";
import { Certificate, CertificateRequest, Challenge, ClusterIssuer, Issuer, Order } from "../../common/api";
import { IssuanceChain } from "./issuance-chain";

const models = { Certificate, CertificateRequest, Order, Challenge, Issuer, ClusterIssuer };

type Kind = keyof typeof models;

function object(uid: string, owner?: string, extra: Partial<FakeObject> = {}, namespace = "team-a") {
  return kubeObject({
    ...extra,
    metadata: {
      uid,
      name: uid,
      namespace,
      ownerReferences: owner ? [{ uid: owner }] : [],
      annotations: { "cert-manager.io/certificate-revision": "1" },
    },
  });
}

const ready = { status: { conditions: [{ type: "Ready", status: "True" }] } };

describe("IssuanceChain", () => {
  let container: HTMLDivElement;
  let root: Root;
  let stores: Record<Kind, FakeStore>;

  const certificate = object("web", undefined, ready);
  const request = object("web-1", "web");
  const order = object("web-1-order", "web-1", { status: { state: "pending" } });

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    stores = {} as Record<Kind, FakeStore>;

    for (const kind of Object.keys(models) as Kind[]) {
      stores[kind] = new FakeStore();
      vi.spyOn(models[kind] as unknown as { getStore: () => unknown }, "getStore").mockReturnValue(stores[kind]);
    }

    stores.Certificate.list.mockResolvedValue([certificate]);
    stores.CertificateRequest.list.mockResolvedValue([request]);
    stores.Order.list.mockResolvedValue([order]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  async function settle() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  async function render(cert = certificate) {
    await act(async () => {
      root.render(
        <StrictMode>
          <IssuanceChain object={cert as never} kind="Certificate" />
        </StrictMode>,
      );
    });
    await settle();
  }

  /** The text of the row of a kind, or null without one. */
  function row(name: string): string | null {
    const item = Array.from(container.querySelectorAll(".DrawerItem")).find(
      (el) => el.querySelector(".name")?.textContent === name,
    );
    return item?.querySelector(".value")?.textContent ?? null;
  }

  it.each([
    ["a 403", forbidden(), "cannot read (no permission)"],
    ["a 404", failedWith(404, "the server could not find the requested resource"), "cannot read: the server could"],
    ["a 500", failedWith(500, "etcd timed out"), "cannot read: etcd timed out"],
    ["an error without a status code", noAnswer(), "cannot read: Failed to fetch"],
  ])("gives the reason in the row of a kind whose list failed with %s", async (_name, error, text) => {
    stores.Order.list.mockRejectedValue(error);

    await render();

    expect(row("Certificate Request")).toContain("web-1");
    expect(row("Order")).toContain(text);
  });

  it("links the other objects of the chain, and keeps the list row highlighted", async () => {
    await render();

    const links = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));

    // The Certificate itself, whose details are open, is no link.
    expect(links.map((link) => link.textContent)).toEqual(["web-1", "web-1-order"]);

    act(() => links[1].click());
    expect(Renderer.Navigation.showDetails).toHaveBeenLastCalledWith(
      "/apis/acme.cert-manager.io/v1/namespaces/team-a/orders/web-1-order",
      false,
    );
  });

  it("shows no row for a kind that was read and has no object", async () => {
    stores.Order.list.mockResolvedValue([]);

    await render();

    expect(row("Certificate Request")).toContain("web-1");
    expect(row("Order")).toBeNull();
  });

  it("takes an aborted load for no failure, and aborts its loads when it goes", async () => {
    stores.Order.list.mockImplementation(
      (_ns, signal) => new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(aborted()))),
    );

    await render();
    expect(row("Order")).toBeNull();

    act(() => root.render(null));
    await settle();

    expect(stores.Order.list.mock.calls.every(([, signal]) => signal?.aborted)).toBe(true);
    expect(stores.Order.loadErrors).toEqual([]);
    expect(stores.Order.subscribe).not.toHaveBeenCalled();
  });

  it("keeps the objects of other namespaces in a store whose list is refused", async () => {
    const other = object("other-order", undefined, {}, "team-b");

    stores.Order.items.replace([other]);
    stores.Order.list.mockRejectedValue(forbidden());

    await render();

    expect(stores.Order.items.slice()).toEqual([other]);
  });

  it("shows an object that is in the store although another namespace could not be read", async () => {
    await render();

    stores.Order.list.mockImplementation((ns) =>
      ns === "team-a" ? Promise.resolve([order]) : Promise.reject(forbidden()),
    );
    await act(async () => {
      await stores.Order.loadAll({ namespaces: ["team-a", "team-b"], onLoadFailure: () => {} });
    });

    expect(stores.Order.loadErrors).toHaveLength(1);
    expect(row("Order")).toContain("web-1-order");
  });

  it("follows a later load of the store, one that a list page starts included", async () => {
    stores.Order.list.mockRejectedValue(forbidden());
    await render();
    expect(row("Order")).toBe("cannot read (no permission)");

    stores.Order.list.mockResolvedValue([order]);
    await act(async () => {
      await stores.Order.loadAll({ namespaces: ["team-a"], onLoadFailure: () => {} });
    });

    expect(row("Order")).toContain("web-1-order");
  });

  describe("of a Certificate that is not Ready", () => {
    const issuerRef = { name: "ca", kind: "Issuer" };
    const stuck = object("web", undefined, {
      spec: { issuerRef },
      status: { conditions: [{ type: "Ready", status: "False" }] },
    });
    const pending = object("web-1", "web", {
      status: {
        conditions: [
          { type: "Approved", status: "True" },
          { type: "Ready", status: "False", reason: "Pending", message: "Waiting on the order" },
        ],
      },
    });
    const issuer = (spec: object) => object("ca", undefined, { spec, ...ready });

    beforeEach(() => {
      stores.Certificate.list.mockResolvedValue([stuck]);
      stores.CertificateRequest.list.mockResolvedValue([pending]);
      stores.Order.list.mockResolvedValue([]);
      stores.Issuer.list.mockResolvedValue([issuer({ acme: {} })]);
    });

    it("names the CertificateRequest that could not be read instead of a cause", async () => {
      stores.CertificateRequest.list.mockRejectedValue(forbidden());

      await render(stuck);

      expect(row("Cause")).toBe("unknown");
      expect(row("Not read")).toBe("CertificateRequest: cannot read (no permission)");
      expect(row("Next step")).toBeNull();
    });

    it("names the Order that could not be read, with what the request reports", async () => {
      stores.Order.list.mockRejectedValue(failedWith(500, "etcd timed out"));

      await render(stuck);

      expect(row("Cause")).toBe("unknown");
      expect(row("Not read")).toBe("Order: cannot read: etcd timed out");
      expect(row("Reported")).toBe("Waiting on the order (by the CertificateRequest)");
    });

    it("misses no Order for an issuer that is not ACME", async () => {
      stores.Order.list.mockRejectedValue(forbidden());
      stores.Issuer.list.mockResolvedValue([issuer({ ca: { secretName: "ca" } })]);

      await render(stuck);

      expect(row("Blocked at")).toBe("CertificateRequest");
      expect(row("Reported")).toBe("Waiting on the order");

      act(() => container.querySelector<HTMLButtonElement>("button")?.click());
      expect(Renderer.Navigation.showDetails).toHaveBeenLastCalledWith(
        "/apis/cert-manager.io/v1/namespaces/team-a/certificaterequests/web-1",
        false,
      );
    });

    it("names the issuer that could not be read", async () => {
      stores.Issuer.list.mockRejectedValue(noAnswer());

      await render(stuck);

      expect(row("Cause")).toBe("unknown");
      expect(row("Not read")).toBe("Issuer: cannot read: Failed to fetch");
    });

    it("uses an issuer that is in the store although another namespace could not be read", async () => {
      await render(stuck);

      stores.Issuer.list.mockImplementation((ns) =>
        ns === "team-a" ? Promise.resolve([issuer({ acme: {} })]) : Promise.reject(forbidden()),
      );
      await act(async () => {
        await stores.Issuer.loadAll({ namespaces: ["team-a", "team-b"], onLoadFailure: () => {} });
      });

      expect(stores.Issuer.loadErrors).toHaveLength(1);
      expect(row("Not read")).toBeNull();
      expect(row("Blocked at")).toBe("CertificateRequest");
    });
  });
});
