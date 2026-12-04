/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * "Delete (cascade)" context menu item for Certificate resources.
 *
 * Deletes the Certificate object and, if spec.secretName is set, deletes that
 * Secret too. cert-manager does NOT garbage-collect the Secret on Certificate
 * deletion unless --enable-certificate-owner-ref is set on the controller.
 *
 * Every refused step is reported: see runCertificateCascadeDelete.
 *
 * Ref: https://cert-manager.io/docs/usage/certificate/#cleaning-up-after-a-deleted-certificate
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { Certificate } from "../../common/api";
import { getCertSpec } from "../../common/api/accessors";
import { useAccessReview } from "../hooks/use-access-review";
import { certificateDeleteReview } from "./access-reviews";
import { runCertificateCascadeDelete } from "./certificate-delete-cascade";

import type { CertificateStore } from "../../common/api";

type Props = Common.Types.KubeObjectMenuItemProps<Certificate>;

export function CertificateDeleteCascadeMenuItem({ object: cert, toolbar }: Props) {
  const decision = useAccessReview(certificateDeleteReview(cert));

  if (decision === "denied") return null;

  function handleDeleteCascade() {
    const ns = cert.getNs() ?? "";
    const name = cert.getName();
    const secretName = getCertSpec(cert).secretName;

    Renderer.Component.ConfirmDialog.open({
      message: secretName
        ? `Delete Certificate "${name}" in namespace "${ns}" and its managed Secret "${secretName}"?`
        : `Delete Certificate "${name}" in namespace "${ns}"?`,
      labelOk: "Delete",
      ok: () =>
        runCertificateCascadeDelete(
          { namespace: ns, name, secretName },
          {
            deleteCertificate: async () => {
              await (Certificate.getStore() as CertificateStore).api.delete({ name, namespace: ns });
            },
            deleteSecretResponse: async () => {
              const cluster = Renderer.Catalog.getActiveCluster();
              if (!cluster) throw new Error("No active cluster");
              const res = await Renderer.K8sApi.KubeJsonApi.forCluster(cluster.id).getResponse(
                `/api/v1/namespaces/${ns}/secrets/${secretName}`,
                undefined,
                { method: "DELETE" },
              );
              // On a refusal the body is a Kubernetes Status whose message says why.
              let message: string | undefined;
              if (!res.ok && res.status !== 404) {
                try {
                  message = ((await res.json()) as { message?: string } | null)?.message;
                } catch {
                  // no readable body
                }
              }
              return { ok: res.ok, status: res.status, statusText: res.statusText, message };
            },
            notifyError: (message) => Renderer.Component.Notifications.error(message),
          },
        ),
    });
  }

  return (
    <Renderer.Component.MenuItem onClick={handleDeleteCascade}>
      <Renderer.Component.Icon material="delete_sweep" interactive={toolbar} title="Delete (cascade)" />
      <span className="title">Delete (cascade)</span>
    </Renderer.Component.MenuItem>
  );
}
