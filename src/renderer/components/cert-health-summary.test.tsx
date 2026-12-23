// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CertHealthSummary } from "./cert-health-summary";
import styles from "./cert-health-summary.module.scss";

import type { CertificateStore } from "../../common/api";
import type { CertTile } from "../pages/list-filters";

const readyCertificate = { status: { conditions: [{ type: "Ready", status: "True" }] } };
const failingCertificate = { status: { conditions: [{ type: "Ready", status: "False" }] } };

function renderWith(store: { items: unknown[]; contextItems: unknown[] }) {
  const { container } = render(<CertHealthSummary store={store as unknown as CertificateStore} />);

  return container.firstElementChild as HTMLElement | null;
}

afterEach(() => {
  cleanup();
});

describe("CertHealthSummary", () => {
  it("keeps its row, hidden and with its tiles, when it has nothing to count", () => {
    const row = renderWith({ items: [], contextItems: [] });

    expect(row).not.toBeNull();
    expect(row?.style.visibility).toBe("hidden");
    expect(row?.textContent).toContain("Total");
    expect(row?.textContent).toContain("Ready");
  });

  it("shows the counts of a list with a certificate", () => {
    const row = renderWith({ items: [failingCertificate], contextItems: [failingCertificate] });

    expect(row?.style.visibility).not.toBe("hidden");
    expect(row?.textContent).toContain("1Total");
    expect(row?.textContent).toContain("0Ready");
    expect(row?.textContent).toContain("1Not Ready");
  });

  it("counts only the certificates of the namespaces in the filter", () => {
    const row = renderWith({
      items: [readyCertificate, failingCertificate],
      contextItems: [readyCertificate],
    });

    expect(row?.textContent).toContain("1Total");
    expect(row?.textContent).toContain("1Ready");
    expect(row?.textContent).not.toContain("Not Ready");
  });

  it("hides the counts when the namespaces in the filter have no certificate", () => {
    const row = renderWith({ items: [readyCertificate], contextItems: [] });

    expect(row?.style.visibility).toBe("hidden");
  });

  describe("its tiles", () => {
    const store = {
      items: [readyCertificate, failingCertificate],
      contextItems: [readyCertificate, failingCertificate],
    } as unknown as CertificateStore;

    function renderTiles(active?: CertTile) {
      const onSelect = vi.fn();

      render(<CertHealthSummary store={store} active={active} onSelect={onSelect} />);

      return { onSelect, tile: (id: CertTile) => screen.getByTestId(`cert-health-tile-${id}`) };
    }

    it("are cards of the host that are buttons, named by their text", () => {
      const { tile } = renderTiles();

      for (const [id, text] of [
        ["total", "2Total"],
        ["ready", "1Ready"],
        ["notReady", "1Not Ready"],
      ] as const) {
        expect(tile(id).tagName).toBe("BUTTON");
        expect(tile(id).classList).toContain("Card");
        expect(tile(id).textContent).toBe(text);
        expect(tile(id).hasAttribute("aria-label")).toBe(false);
      }
    });

    it("mark the active one, Total without a filter", () => {
      const activeTiles = () =>
        screen
          .getAllByRole("button")
          .filter((tile) => tile.classList.contains(styles.active))
          .map((tile) => tile.dataset.testid);

      renderTiles();
      expect(activeTiles()).toEqual(["cert-health-tile-total"]);

      cleanup();
      renderTiles("notReady");
      expect(activeTiles()).toEqual(["cert-health-tile-notReady"]);
    });

    it("select what they count, and a click on the active one or Total clears the filter", () => {
      const { onSelect, tile } = renderTiles("ready");

      fireEvent.click(tile("notReady"));
      expect(onSelect).toHaveBeenLastCalledWith("notReady");

      fireEvent.click(tile("ready"));
      expect(onSelect).toHaveBeenLastCalledWith("total");

      fireEvent.click(tile("total"));
      expect(onSelect).toHaveBeenLastCalledWith("total");
    });

    it("show the active one also when it counts nothing", () => {
      const { tile } = renderTiles("expired");

      expect(tile("expired").textContent).toBe("0Expired");
      expect(screen.queryByTestId("cert-health-tile-expiring")).toBeNull();
    });
  });
});
