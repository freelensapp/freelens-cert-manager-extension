// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { kubeJsonApiPost } from "../../../test/freelens-extensions";
import {
  type AccessReviewInput,
  clearAccessReviewCache,
  combineDecision,
  reviewKey,
  useAccessReview,
} from "./use-access-review";

const allowed = { status: { allowed: true } };
const denied = { status: { allowed: false } };

describe("combineDecision", () => {
  it("allows when there is nothing to check", () => {
    expect(combineDecision([])).toBe("allowed");
  });
  it("allows when any review allows (OR)", () => {
    expect(combineDecision([false, true])).toBe("allowed");
  });
  it("denies only when every review denies", () => {
    expect(combineDecision([false, false])).toBe("denied");
  });
  it("is unknown when none allow but some could not be decided", () => {
    expect(combineDecision([false, "error"])).toBe("unknown");
  });
});

describe("reviewKey", () => {
  it("serializes the attributes stably", () => {
    expect(
      reviewKey({ group: "cert-manager.io", resource: "certificates", verb: "delete", namespace: "a", name: "x" }),
    ).toBe("cert-manager.io:certificates::delete:a:x");
  });
});

describe("useAccessReview", () => {
  let container: HTMLDivElement;
  let root: Root;

  const review: AccessReviewInput = {
    group: "cert-manager.io",
    resource: "certificates",
    verb: "delete",
    namespace: "a",
    name: "x",
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    clearAccessReviewCache();
    kubeJsonApiPost.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function Harness({ input }: { input: AccessReviewInput }) {
    return <span>{useAccessReview(input)}</span>;
  }

  async function render(input: AccessReviewInput) {
    await act(async () => {
      root.render(<Harness input={input} />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("is allowed with no review and posts nothing", async () => {
    await render(null);
    expect(container.textContent).toBe("allowed");
    expect(kubeJsonApiPost).not.toHaveBeenCalled();
  });

  it("denies when the review denies", async () => {
    kubeJsonApiPost.mockResolvedValue(denied);
    await render(review);
    expect(container.textContent).toBe("denied");
  });

  it("allows when the review allows", async () => {
    kubeJsonApiPost.mockResolvedValue(allowed);
    await render(review);
    expect(container.textContent).toBe("allowed");
  });

  it("allows when any of a list of reviews allows", async () => {
    kubeJsonApiPost.mockResolvedValueOnce(denied).mockResolvedValueOnce(allowed);
    await render([
      { group: "cert-manager.io", resource: "signers", verb: "approve", name: "issuers.cert-manager.io/a.ca" },
      { group: "cert-manager.io", resource: "signers", verb: "approve", name: "issuers.cert-manager.io/*" },
    ]);
    expect(container.textContent).toBe("allowed");
  });

  it("is unknown (not hidden) when the review fails", async () => {
    kubeJsonApiPost.mockRejectedValue(new Error("network"));
    await render(review);
    expect(container.textContent).toBe("unknown");
  });

  it("caches a review, so a second mount does not post again", async () => {
    kubeJsonApiPost.mockResolvedValue(allowed);
    await render(review);
    await act(() => root.unmount());
    root = createRoot((container = document.createElement("div")));
    document.body.append(container);
    await render(review);
    expect(kubeJsonApiPost).toHaveBeenCalledTimes(1);
  });
});
