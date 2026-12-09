/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 */

import { CertificateRequest, type CertificateRequestStore } from "../../common/api";
import { ResourceEditYamlMenuItem } from "./resource-edit-yaml-menu-item";

import type { Common } from "@freelensapp/extensions";

type Props = Common.Types.KubeObjectMenuItemProps<CertificateRequest>;

export function CertificateRequestEditMenuItem({ object, toolbar }: Props) {
  const api = CertificateRequest.getStore<CertificateRequest, CertificateRequestStore>().api;
  return <ResourceEditYamlMenuItem object={object} api={api} toolbar={toolbar} />;
}
