/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { load } from "js-yaml";
import { observer } from "mobx-react";
import { useState } from "react";
import { Certificate, type CertificateApi, type CertificateStore } from "../../common/api";
import { getCertSpec, getCertStatus, isCertReady } from "../../common/api/accessors";
import { CertHealthSummaryObserver } from "../components/cert-health-summary";
import { CertificateWizardDialog } from "../components/certificate-wizard-dialog";
import { ValidityBar } from "../components/validity-bar";
import { YamlEditorDialogHost } from "../components/yaml-editor-dialog-host";
import { type CertTile, certificateSearch, certificateSort, certMatchesTile, searchFields } from "./list-filters";
import { NotInstalled } from "./not-installed";

const TILE_LABEL: Record<Exclude<CertTile, "total">, string> = {
  ready: "Ready",
  notReady: "Not Ready",
  expiring: "Expiring soon",
  expired: "Expired",
};

export const CertificatesPage = observer(function CertificatesPage() {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [tile, setTile] = useState<CertTile>("total");

  let store: ReturnType<typeof Certificate.getStore<Certificate>>;
  try {
    store = Certificate.getStore<Certificate>();
  } catch {
    return <NotInstalled resource="Certificate" />;
  }

  async function handleCreate(yamlStr: string) {
    const data = load(yamlStr) as Record<string, unknown>;
    const meta = data.metadata as Record<string, unknown>;
    const api = (store as unknown as CertificateStore).api;
    await api.create(
      { name: String(meta?.name ?? ""), namespace: String(meta?.namespace ?? "default") },
      data as Parameters<typeof api.create>[1],
    );
    setWizardOpen(false);
  }

  // Date.now() is read inside filterItems: the page does not re-render when the
  // store's items change, so the cutoff must be computed as the list filters.
  const filterItems =
    tile === "total"
      ? undefined
      : [(certs: Certificate[]) => certs.filter((cert) => certMatchesTile(cert, tile, Date.now()))];

  const customizeHeader =
    tile === "total"
      ? undefined
      : // Keep every placeholder (dropping one hides the search box); just add the filter note.
        [
          (placeholders: { info?: React.ReactNode }) => ({
            ...placeholders,
            info: (
              <span>
                Filtered by {TILE_LABEL[tile]}. {placeholders.info}
              </span>
            ),
          }),
        ];

  return (
    <>
      {/* The summary takes its height and the list the rest: the host's main area clips what overflows it, and the
          add button of the list with it. */}
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <CertHealthSummaryObserver store={store as unknown as CertificateStore} active={tile} onSelect={setTile} />
        <div style={{ flex: 1, minHeight: 0 }}>
          <Renderer.Component.KubeObjectListLayout<Certificate, CertificateApi>
            store={store}
            isConfigurable
            tableId="cert-manager-certificates"
            className="CertificatesPage"
            searchFilters={[(cert) => searchFields(cert, certificateSearch(cert))]}
            sortingCallbacks={certificateSort}
            filterItems={filterItems}
            customizeHeader={customizeHeader}
            renderTableHeader={[
              { title: "Name", className: "name", id: "name", sortBy: "name", resizable: true },
              { title: "Namespace", className: "namespace", id: "namespace", sortBy: "namespace", resizable: true },
              { title: "Ready", className: "ready", id: "ready", sortBy: "ready", resizable: true },
              { title: "Secret", className: "secret", id: "secret", sortBy: "secret", resizable: true },
              { title: "Validity", className: "expiry", id: "validity", sortBy: "validity", resizable: true },
            ]}
            renderTableContents={(cert) => {
              const spec = getCertSpec(cert);
              const status = getCertStatus(cert);
              return [
                cert.getName(),
                cert.getNs(),
                isCertReady(cert) ? "✓" : "✗",
                spec.secretName ?? "-",
                <ValidityBar key="validity" notBefore={status.notBefore} notAfter={status.notAfter} />,
              ];
            }}
            addRemoveButtons={{
              onAdd: () => setWizardOpen(true),
              addTooltip: "Create Certificate",
            }}
          />
        </div>
      </div>
      <CertificateWizardDialog isOpen={wizardOpen} onClose={() => setWizardOpen(false)} onSubmit={handleCreate} />
      <YamlEditorDialogHost />
    </>
  );
});
