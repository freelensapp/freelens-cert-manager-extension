/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 */

import { Challenge, type ChallengeStore } from "../../common/api";
import { ResourceEditYamlMenuItem } from "./resource-edit-yaml-menu-item";

import type { Common } from "@freelensapp/extensions";

type Props = Common.Types.KubeObjectMenuItemProps<Challenge>;

export function ChallengeEditMenuItem({ object, toolbar }: Props) {
  const api = Challenge.getStore<Challenge, ChallengeStore>().api;
  return <ResourceEditYamlMenuItem object={object} api={api} toolbar={toolbar} />;
}
