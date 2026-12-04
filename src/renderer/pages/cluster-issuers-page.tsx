/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { load } from "js-yaml";
import { observer } from "mobx-react";
import { useState } from "react";
import { ClusterIssuer, type ClusterIssuerApi, type ClusterIssuerStore } from "../../common/api";
import { getClusterIssuerType, isClusterIssuerReady } from "../../common/api/accessors";
import { YamlEditorDialog } from "../components/yaml-editor-dialog";
import { YamlEditorDialogHost } from "../components/yaml-editor-dialog-host";
import { useAccessReview } from "../hooks/use-access-review";
import { clusterIssuerCreateReview } from "../menus/access-reviews";
import { clusterIssuerSearch, clusterIssuerSort, searchFields } from "./list-filters";
import { NotInstalled } from "./not-installed";

const CLUSTER_ISSUER_TEMPLATE = `apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: my-cluster-issuer
spec:
  selfSigned: {}
`;

export const ClusterIssuersPage = observer(function ClusterIssuersPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [createYaml, setCreateYaml] = useState(CLUSTER_ISSUER_TEMPLATE);
  // Hook before the getStore() early return, so the order of hooks is stable.
  // ClusterIssuers are cluster-scoped, so the + can be checked up front (unlike
  // the namespaced kinds, whose create dialog picks the namespace).
  const canCreate = useAccessReview(clusterIssuerCreateReview());

  let store: ReturnType<typeof ClusterIssuer.getStore<ClusterIssuer>>;
  try {
    store = ClusterIssuer.getStore<ClusterIssuer>();
  } catch {
    return <NotInstalled resource="ClusterIssuer" />;
  }

  const addRemoveButtons =
    canCreate === "denied"
      ? undefined
      : {
          onAdd: () => {
            setCreateYaml(CLUSTER_ISSUER_TEMPLATE);
            setCreateOpen(true);
          },
          addTooltip: "Create ClusterIssuer",
        };

  async function handleCreate(yamlStr: string) {
    const data = load(yamlStr) as Record<string, unknown>;
    const meta = data.metadata as Record<string, unknown>;
    const api = (store as unknown as ClusterIssuerStore).api;
    await api.create({ name: String(meta?.name ?? "") }, data as Parameters<typeof api.create>[1]);
    setCreateOpen(false);
  }

  return (
    <>
      <Renderer.Component.KubeObjectListLayout<ClusterIssuer, ClusterIssuerApi>
        store={store}
        isConfigurable
        tableId="cert-manager-cluster-issuers"
        className="ClusterIssuersPage"
        searchFilters={[(issuer) => searchFields(issuer, clusterIssuerSearch(issuer))]}
        sortingCallbacks={clusterIssuerSort}
        renderTableHeader={[
          { title: "Name", className: "name", id: "name", sortBy: "name", resizable: true },
          { title: "Ready", className: "ready", id: "ready", sortBy: "ready", resizable: true },
          { title: "Type", className: "type", id: "type", sortBy: "type", resizable: true },
        ]}
        renderTableContents={(issuer) => [
          issuer.getName(),
          isClusterIssuerReady(issuer) ? "✓" : "✗",
          getClusterIssuerType(issuer),
        ]}
        addRemoveButtons={addRemoveButtons}
      />
      <YamlEditorDialog
        isOpen={createOpen}
        title="Create ClusterIssuer"
        value={createYaml}
        onChange={setCreateYaml}
        onClose={() => setCreateOpen(false)}
        onSave={handleCreate}
      />
      <YamlEditorDialogHost />
    </>
  );
});
