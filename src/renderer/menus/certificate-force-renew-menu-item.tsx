/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: GitHub Copilot <copilot@github.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * "Force Renew" context menu item for Certificate resources.
 *
 * Mirrors what `cmctl renew` does: PUT the status subresource with an
 * "Issuing" condition (status=True, reason=ManuallyTriggered). This signals
 * cert-manager's trigger controller to begin re-issuance immediately.
 *
 * Ref: cert-manager pkg/ctl/renew.go — UpdateStatus path
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { useAccessReview } from "../hooks/use-access-review";
import { forceRenewReview } from "./access-reviews";

import type { Certificate } from "../../common/api";

type Props = Common.Types.KubeObjectMenuItemProps<Certificate>;

export function CertificateForceRenewMenuItem({ object: cert, toolbar }: Props) {
  const decision = useAccessReview(forceRenewReview(cert));

  if (decision === "denied") return null;

  function handleForceRenew() {
    const ns = cert.getNs();
    const name = cert.getName();

    Renderer.Component.ConfirmDialog.open({
      message: `Force-renew Certificate "${name}" in namespace "${ns}"?\n\ncert-manager will immediately begin issuing a replacement certificate.`,
      labelOk: "Force Renew",
      ok: async () => {
        try {
          const cluster = Renderer.Catalog.getActiveCluster();
          if (!cluster) throw new Error("No active cluster");
          const api = Renderer.K8sApi.KubeJsonApi.forCluster(cluster.id);

          const rawCert = cert as any;
          const existingConditions = ((rawCert.status?.conditions ?? []) as Array<{ type: string }>).filter(
            (c: { type: string }) => c.type !== "Issuing",
          );

          const body = {
            apiVersion: "cert-manager.io/v1",
            kind: "Certificate",
            metadata: rawCert.metadata,
            status: {
              ...rawCert.status,
              conditions: [
                ...existingConditions,
                {
                  type: "Issuing",
                  status: "True",
                  reason: "ManuallyTriggered",
                  message: `Certificate "${name}" re-issuance manually triggered.`,
                  lastTransitionTime: new Date().toISOString(),
                  observedGeneration: rawCert.metadata?.generation ?? 0,
                },
              ],
            },
          };

          await api.put(`/apis/cert-manager.io/v1/namespaces/${ns}/certificates/${name}/status`, {
            data: body,
          });
        } catch (err) {
          Renderer.Component.Notifications.error(
            `Failed to force-renew Certificate "${ns}/${name}": ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    });
  }

  return (
    <Renderer.Component.MenuItem onClick={handleForceRenew}>
      <Renderer.Component.Icon material="autorenew" interactive={toolbar} title="Force Renew" />
      <span className="title">Force Renew</span>
    </Renderer.Component.MenuItem>
  );
}
