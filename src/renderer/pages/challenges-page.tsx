/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { Challenge, type ChallengeApi } from "../../common/api";
import { acmeStateLabel, getChallengeSpec, getChallengeStatus } from "../../common/api/accessors";
import { YamlEditorDialogHost } from "../components/yaml-editor-dialog-host";
import { challengeSearch, challengeSort, searchFields } from "./list-filters";
import { NotInstalled } from "./not-installed";

export const ChallengesPage = observer(function ChallengesPage() {
  let store: ReturnType<typeof Challenge.getStore<Challenge>>;
  try {
    store = Challenge.getStore<Challenge>();
  } catch {
    return <NotInstalled resource="Challenge" />;
  }

  return (
    <>
      <Renderer.Component.KubeObjectListLayout<Challenge, ChallengeApi>
        store={store}
        isConfigurable
        tableId="cert-manager-challenges"
        className="ChallengesPage"
        searchFilters={[(challenge) => searchFields(challenge, challengeSearch(challenge))]}
        sortingCallbacks={challengeSort}
        renderTableHeader={[
          { title: "Name", className: "name", id: "name", sortBy: "name", resizable: true },
          { title: "Namespace", className: "namespace", id: "namespace", sortBy: "namespace", resizable: true },
          { title: "State", className: "state", id: "state", sortBy: "state", resizable: true },
          { title: "Domain", className: "domain", id: "domain", sortBy: "domain", resizable: true },
          { title: "Type", className: "type", id: "type", sortBy: "type", resizable: true },
          { title: "Issuer", className: "issuer", id: "issuer", sortBy: "issuer", resizable: true },
        ]}
        renderTableContents={(challenge) => {
          const spec = getChallengeSpec(challenge);
          const status = getChallengeStatus(challenge);
          const issuerRef = spec.issuerRef;
          const domain = spec.dnsName ? (spec.wildcard ? `*.${spec.dnsName}` : spec.dnsName) : "-";
          return [
            challenge.getName(),
            challenge.getNs(),
            acmeStateLabel(status.state),
            domain,
            spec.type ?? "-",
            issuerRef ? `${issuerRef.kind}/${issuerRef.name}` : "-",
          ];
        }}
      />
      <YamlEditorDialogHost />
    </>
  );
});
