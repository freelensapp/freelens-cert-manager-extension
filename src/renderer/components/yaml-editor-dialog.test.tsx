// @vitest-environment jsdom

/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * The one reused dialog must not carry a failed Save's error into the next
 * object it is opened for.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YamlEditorDialog } from "./yaml-editor-dialog";

describe("YamlEditorDialog", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function renderDialog(props: Partial<React.ComponentProps<typeof YamlEditorDialog>>) {
    const full: React.ComponentProps<typeof YamlEditorDialog> = {
      isOpen: true,
      title: "Edit YAML",
      value: "kind: Certificate",
      onChange: vi.fn(),
      onClose: vi.fn(),
      onSave: vi.fn<(yaml: string) => Promise<void>>().mockResolvedValue(),
      ...props,
    };
    act(() => root.render(<YamlEditorDialog {...full} />));
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text);
    if (!found) throw new Error(`no button labelled "${text}"`);
    return found as HTMLButtonElement;
  }

  it("clears a failed Save's error when it is reopened for another object", async () => {
    const onSave = vi
      .fn<(yaml: string) => Promise<void>>()
      .mockRejectedValue(new Error("mapping values are not allowed"));
    renderDialog({ isOpen: true, title: "first", onSave });

    await act(async () => {
      button("Save").click();
    });
    expect(container.textContent).toContain("mapping values are not allowed");

    // Close, then reopen for a different object.
    renderDialog({ isOpen: false, title: "first", onSave });
    renderDialog({
      isOpen: true,
      title: "second",
      onSave: vi.fn<(yaml: string) => Promise<void>>().mockResolvedValue(),
    });

    expect(container.textContent).not.toContain("mapping values are not allowed");
  });
});
