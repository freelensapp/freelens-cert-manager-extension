// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * A denied write action hides itself; a loading or allowed one shows. A
 * request decided while its menu is open still renders null without crashing,
 * because the access-review hook runs before that early return.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessDecision } from "../hooks/use-access-review";

const decision: { value: AccessDecision } = { value: "allowed" };

vi.mock("../hooks/use-access-review", () => ({
  useAccessReview: vi.fn(() => decision.value),
}));

import { useAccessReview } from "../hooks/use-access-review";
import { CertificateForceRenewMenuItem } from "./certificate-force-renew-menu-item";
import { CertificateRequestApproveMenuItem } from "./certificate-request-approve-menu-item";

import type { Certificate, CertificateRequest } from "../../common/api";

function certificate() {
  return { kind: "Certificate", getName: () => "app", getNs: () => "team-a" } as unknown as Certificate;
}

function certRequest(conditions: Array<{ type: string; status: string }> = []) {
  return {
    kind: "CertificateRequest",
    getName: () => "app-1",
    getNs: () => "team-a",
    spec: { issuerRef: { name: "ca", kind: "Issuer" } },
    status: { conditions },
  } as unknown as CertificateRequest;
}

describe("write actions hidden by a denied access review", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    decision.value = "allowed";
    vi.mocked(useAccessReview).mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(node: React.ReactNode) {
    act(() => root.render(node));
  }

  it("shows Force Renew when allowed and hides it when denied", () => {
    render(<CertificateForceRenewMenuItem object={certificate()} toolbar={false} />);
    expect(container.textContent).toContain("Force Renew");

    decision.value = "denied";
    render(<CertificateForceRenewMenuItem object={certificate()} toolbar={false} />);
    expect(container.textContent).not.toContain("Force Renew");
    expect(container.firstElementChild).toBeNull();
  });

  it("keeps Force Renew visible while the review is loading", () => {
    decision.value = "loading";
    render(<CertificateForceRenewMenuItem object={certificate()} toolbar={false} />);
    expect(container.textContent).toContain("Force Renew");
  });

  it("shows Approve for an undecided request when allowed", () => {
    render(<CertificateRequestApproveMenuItem object={certRequest()} toolbar={false} />);
    expect(container.textContent).toContain("Approve");
  });

  it("hides Approve when the signer review is denied", () => {
    decision.value = "denied";
    render(<CertificateRequestApproveMenuItem object={certRequest()} toolbar={false} />);
    expect(container.firstElementChild).toBeNull();
  });

  it("renders null for a request decided with its menu open, with the hook still called", () => {
    render(
      <CertificateRequestApproveMenuItem
        object={certRequest([{ type: "Approved", status: "True" }])}
        toolbar={false}
      />,
    );
    expect(container.firstElementChild).toBeNull();
    // The hook ran before the early return, so its order is unchanged.
    expect(useAccessReview).toHaveBeenCalled();
  });
});
