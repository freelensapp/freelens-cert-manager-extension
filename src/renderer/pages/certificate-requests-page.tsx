/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { load } from "js-yaml";
import { observer } from "mobx-react";
import { useState } from "react";
import { CertificateRequest, type CertificateRequestApi, type CertificateRequestStore } from "../../common/api";
import { getCertReqSpec, isCertReqApproved, isCertReqDenied, isCertReqReady } from "../../common/api/accessors";
import { YamlEditorDialog } from "../components/yaml-editor-dialog";
import { YamlEditorDialogHost } from "../components/yaml-editor-dialog-host";
import { certRequestSearch, certRequestSort, searchFields } from "./list-filters";
import { NotInstalled } from "./not-installed";

const CERT_REQUEST_TEMPLATE = `apiVersion: cert-manager.io/v1
kind: CertificateRequest
metadata:
  name: my-certificate-request
  namespace: default
spec:
  issuerRef:
    name: my-issuer
    kind: Issuer
  # request: <base64-encoded PEM CSR>
  duration: 2160h
`;

export const CertificateRequestsPage = observer(function CertificateRequestsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [createYaml, setCreateYaml] = useState(CERT_REQUEST_TEMPLATE);

  let store: ReturnType<typeof CertificateRequest.getStore<CertificateRequest>>;
  try {
    store = CertificateRequest.getStore<CertificateRequest>();
  } catch {
    return <NotInstalled resource="CertificateRequest" />;
  }

  async function handleCreate(yamlStr: string) {
    const data = load(yamlStr) as Record<string, unknown>;
    const meta = data.metadata as Record<string, unknown>;
    const api = (store as unknown as CertificateRequestStore).api;
    await api.create(
      { name: String(meta?.name ?? ""), namespace: String(meta?.namespace ?? "default") },
      data as Parameters<typeof api.create>[1],
    );
    setCreateOpen(false);
  }

  return (
    <>
      <Renderer.Component.KubeObjectListLayout<CertificateRequest, CertificateRequestApi>
        store={store}
        isConfigurable
        tableId="cert-manager-certificate-requests"
        className="CertificateRequestsPage"
        searchFilters={[(cr) => searchFields(cr, certRequestSearch(cr))]}
        sortingCallbacks={certRequestSort}
        renderTableHeader={[
          { title: "Name", className: "name", id: "name", sortBy: "name", resizable: true },
          { title: "Namespace", className: "namespace", id: "namespace", sortBy: "namespace", resizable: true },
          { title: "Ready", className: "ready", id: "ready", sortBy: "ready", resizable: true },
          { title: "Approved", className: "approved", id: "approved", sortBy: "approved", resizable: true },
          { title: "Issuer", className: "issuer", id: "issuer", sortBy: "issuer", resizable: true },
        ]}
        renderTableContents={(cr) => {
          const issuerRef = getCertReqSpec(cr).issuerRef;
          return [
            cr.getName(),
            cr.getNs(),
            isCertReqReady(cr) ? "✓" : "✗",
            isCertReqApproved(cr) ? "✓" : isCertReqDenied(cr) ? "Denied" : "-",
            issuerRef ? `${issuerRef.kind}/${issuerRef.name}` : "-",
          ];
        }}
        addRemoveButtons={{
          onAdd: () => {
            setCreateYaml(CERT_REQUEST_TEMPLATE);
            setCreateOpen(true);
          },
          addTooltip: "Create CertificateRequest",
        }}
      />
      <YamlEditorDialog
        isOpen={createOpen}
        title="Create CertificateRequest"
        value={createYaml}
        onChange={setCreateYaml}
        onClose={() => setCreateOpen(false)}
        onSave={handleCreate}
      />
      <YamlEditorDialogHost />
    </>
  );
});
