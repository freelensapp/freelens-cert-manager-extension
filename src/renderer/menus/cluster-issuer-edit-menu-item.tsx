/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 */

import { ClusterIssuer, type ClusterIssuerStore } from "../../common/api";
import { ResourceEditYamlMenuItem } from "./resource-edit-yaml-menu-item";

import type { Common } from "@freelensapp/extensions";

type Props = Common.Types.KubeObjectMenuItemProps<ClusterIssuer>;

export function ClusterIssuerEditMenuItem({ object, toolbar }: Props) {
  const api = ClusterIssuer.getStore<ClusterIssuer, ClusterIssuerStore>().api;
  return <ResourceEditYamlMenuItem object={object} api={api} toolbar={toolbar} />;
}
