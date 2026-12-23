// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 *
 * The dialog of "Delete (stuck)" on a Challenge, after the read of its Order.
 */

import { Renderer } from "@freelensapp/extensions";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aborted, failedWith, forbidden, noAnswer } from "../../../test/request-errors";
import { Challenge, Order } from "../../common/api";
import { ChallengeDeleteStuckMenuItem } from "./challenge-delete-stuck-menu-item";

vi.mock("../hooks/use-access-review", () => ({ useAccessReview: () => "allowed" }));

const challenge = {
  getName: () => "web-1-0",
  getNs: () => "team-a",
  metadata: { ownerReferences: [{ kind: "Order", name: "web-1" }] },
  status: { state: "pending" },
} as unknown as Challenge;

describe("Delete (stuck) of a Challenge", () => {
  let container: HTMLDivElement;
  let root: Root;
  const get = vi.fn();
  const remove = vi.fn();

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    get.mockReset();
    remove.mockReset().mockResolvedValue(undefined);
    vi.mocked(Renderer.Component.ConfirmDialog.open).mockReset();
    vi.mocked(Renderer.Component.Notifications.error).mockReset();
    vi.spyOn(Order as unknown as { getStore: () => unknown }, "getStore").mockReturnValue({ api: { get } });
    vi.spyOn(Challenge as unknown as { getStore: () => unknown }, "getStore").mockReturnValue({
      api: { delete: remove },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  /** Clicks the item, confirms its dialog, and returns the text of the dialog. */
  async function confirm(): Promise<string> {
    act(() => root.render(<ChallengeDeleteStuckMenuItem object={challenge} toolbar={false} />));
    await act(async () => container.querySelector("button")?.click());

    const params = vi.mocked(Renderer.Component.ConfirmDialog.open).mock.calls[0][0];

    act(() => root.render(params.message));
    await params.ok?.();

    return container.textContent ?? "";
  }

  it("says that the Order is gone for a 404", async () => {
    get.mockRejectedValue(failedWith(404, 'orders "web-1" not found'));

    expect(await confirm()).toContain('Its Order "web-1" is gone; nothing recreates the Challenge.');
    expect(get).toHaveBeenCalledWith({ name: "web-1", namespace: "team-a" });
    expect(remove).toHaveBeenCalledWith({ name: "web-1-0", namespace: "team-a" });
  });

  it.each([
    ["a 403", forbidden(), "cannot read (no permission)"],
    ["a 500", failedWith(500, "etcd timed out"), "cannot read: etcd timed out"],
    ["an error without a status code", noAnswer(), "cannot read: Failed to fetch"],
    ["an aborted request", aborted(), "cannot read: The operation was aborted."],
  ])("gives the reason and promises no retry for %s, and still deletes", async (_name, error, text) => {
    get.mockRejectedValue(error);

    const dialog = await confirm();

    expect(dialog).toContain(text);
    expect(dialog).toContain("does not promise a retry");
    expect(dialog).not.toContain("is gone");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(Renderer.Component.Notifications.error).not.toHaveBeenCalled();
  });

  it("says that a working Order recreates the Challenge", async () => {
    get.mockResolvedValue({ getName: () => "web-1", getNs: () => "team-a", status: { state: "pending" } });

    expect(await confirm()).toContain("Its Order recreates it.");
  });
});
