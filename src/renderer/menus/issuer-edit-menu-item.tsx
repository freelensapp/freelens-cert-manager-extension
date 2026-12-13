/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 */

import { Issuer, type IssuerStore } from "../../common/api";
import { ResourceEditYamlMenuItem } from "./resource-edit-yaml-menu-item";

import type { Common } from "@freelensapp/extensions";

type Props = Common.Types.KubeObjectMenuItemProps<Issuer>;

export function IssuerEditMenuItem({ object, toolbar }: Props) {
  const api = Issuer.getStore<Issuer, IssuerStore>().api;
  return <ResourceEditYamlMenuItem object={object} api={api} toolbar={toolbar} />;
}
