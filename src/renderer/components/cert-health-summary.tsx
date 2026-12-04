/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Health summary bar for the Certificates list page.
 * Shows total / ready / not-ready / expiring-soon / expired counts, and each
 * tile is a filter: clicking one lists what it counts, clicking it again (or
 * Total) clears the filter. The counts read `store.contextItems` and do not
 * change while a tile filters the list below.
 */

import { observer } from "mobx-react";
import { getCertStatus, isCertReady } from "../../common/api/accessors";
import { type CertTile, EXPIRING_SOON_DAYS, expiryDays } from "../pages/list-filters";

import type { Certificate, CertificateStore } from "../../common/api";

interface Counts {
  total: number;
  ready: number;
  notReady: number;
  expiringSoon: number;
  expired: number;
}

function computeCounts(certs: Certificate[], now: number): Counts {
  let ready = 0;
  let expiringSoon = 0;
  let expired = 0;

  for (const cert of certs) {
    if (isCertReady(cert)) ready++;
    const days = expiryDays(getCertStatus(cert).notAfter, now);
    if (days !== null) {
      if (days < 0) expired++;
      else if (days < EXPIRING_SOON_DAYS) expiringSoon++;
    }
  }

  return { total: certs.length, ready, notReady: certs.length - ready, expiringSoon, expired };
}

interface TileProps {
  tile: CertTile;
  value: number;
  label: string;
  color: string;
  pressed: boolean;
  onClick: () => void;
}

function Tile({ tile, value, label, color, pressed, onClick }: TileProps) {
  return (
    <button
      type="button"
      data-testid={`cert-health-tile-${tile}`}
      aria-pressed={pressed}
      onClick={onClick}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "6px 16px",
        borderRadius: "6px",
        background: "rgba(128,128,128,0.08)",
        border: pressed ? "1px solid var(--colorInfo, #3d90ce)" : "1px solid transparent",
        minWidth: "72px",
        gap: "2px",
        cursor: "pointer",
        font: "inherit",
        color: "inherit",
      }}
    >
      <span style={{ fontSize: "1.4em", fontWeight: 700, color }}>{value}</span>
      <span style={{ fontSize: "0.72em", opacity: 0.7, whiteSpace: "nowrap" }}>{label}</span>
    </button>
  );
}

interface Props {
  store: CertificateStore;
  active?: CertTile;
  onSelect?: (tile: CertTile) => void;
}

export function CertHealthSummary({ store, active = "total", onSelect }: Props) {
  // `items` keeps the objects of the namespaces selected before; the list shows `contextItems`.
  const certs = store.contextItems as Certificate[];
  const counts = computeCounts(certs, Date.now());

  function select(tile: CertTile) {
    // A second click on the active tile, or Total, clears the filter.
    onSelect?.(tile === active || tile === "total" ? "total" : tile);
  }

  const tiles: Array<{ tile: CertTile; value: number; label: string; color: string; always: boolean }> = [
    {
      tile: "total",
      value: counts.total,
      label: "Total",
      color: "var(--colorTextPrimary, currentColor)",
      always: true,
    },
    { tile: "ready", value: counts.ready, label: "Ready", color: "#66bb6a", always: true },
    { tile: "notReady", value: counts.notReady, label: "Not Ready", color: "#ef5350", always: false },
    { tile: "expiring", value: counts.expiringSoon, label: "Expiring", color: "#ffa726", always: false },
    { tile: "expired", value: counts.expired, label: "Expired", color: "#ef5350", always: false },
  ];

  return (
    <div
      style={{
        display: "flex",
        gap: "8px",
        padding: "8px 0 4px",
        flexWrap: "wrap",
        // With nothing to count the row keeps its place, hidden: the namespace filter's menu is a portal that does not
        // follow the filter, so a row appearing under an open menu would leave the menu on top of the filter. A tile
        // that is the active filter keeps the row visible so the filter can be cleared, even in an empty namespace.
        visibility: certs.length > 0 || active !== "total" ? "visible" : "hidden",
      }}
    >
      {tiles
        .filter(({ tile, value, always }) => always || value > 0 || active === tile)
        .map(({ tile, value, label, color }) => (
          <Tile
            key={tile}
            tile={tile}
            value={value}
            label={label}
            color={color}
            pressed={active === tile}
            onClick={() => select(tile)}
          />
        ))}
    </div>
  );
}

export const CertHealthSummaryObserver = observer(CertHealthSummary);
