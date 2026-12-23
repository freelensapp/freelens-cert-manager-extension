// @vitest-environment jsdom

import { Renderer } from "@freelensapp/extensions";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStore, kubeObject } from "../../../test/kube-object-store";
import { failedWith, forbidden } from "../../../test/request-errors";
import { CertificateDetails } from "./certificate-details";

const getSecret = vi.mocked(Renderer.K8sApi.secretsApi.get);
const showDetails = vi.mocked(Renderer.Navigation.showDetails);

function renderDetails(spec: { secretName?: string }) {
  const certificate = kubeObject({ metadata: { name: "web", namespace: "team-a" }, spec });
  const { container } = render(<CertificateDetails object={certificate as never} />);

  return Array.from(container.querySelectorAll(".DrawerItem")).find(
    (item) => item.querySelector(".name")?.textContent === "Secret Name",
  );
}

describe("CertificateDetails", () => {
  beforeEach(() => {
    vi.spyOn(Renderer.K8sApi, "ingressStore", "get").mockReturnValue(new FakeStore() as never);
    getSecret.mockReset();
    showDetails.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each([
    ["was read", () => Promise.resolve({ data: {} } as never)],
    ["does not exist yet", () => Promise.reject(failedWith(404, "secrets not found"))],
    ["may not be read", () => Promise.reject(forbidden())],
  ])("links the Secret when it %s, and keeps the Certificate highlighted in the list", async (_name, read) => {
    getSecret.mockImplementation(read);

    const item = renderDetails({ secretName: "web-tls" });

    await waitFor(() => expect(getSecret).toHaveBeenCalled());

    const link = item?.querySelector("button");

    expect(link?.textContent).toBe("web-tls");
    fireEvent.click(link as HTMLButtonElement);
    expect(showDetails).toHaveBeenCalledExactlyOnceWith("/api/v1/namespaces/team-a/secrets/web-tls", false);
  });

  it("links nothing without the name of a Secret", () => {
    const item = renderDetails({});

    expect(item?.querySelector(".value")?.textContent).toBe("-");
    expect(item?.querySelector("button")).toBeNull();
  });
});
