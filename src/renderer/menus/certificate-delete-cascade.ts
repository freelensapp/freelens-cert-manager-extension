/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * The cascade delete of a Certificate and its managed Secret, with every
 * refused step reported. The Certificate goes first: cert-manager re-issues a
 * Certificate that has lost its Secret, so a refused Certificate delete stops
 * the cascade and leaves the Secret alone. The Secret delete reads the HTTP
 * response (a rejected delete hides the status): a 2xx or a 404 — already
 * gone — is done, anything else means only the Certificate was deleted.
 *
 * The side effects are injected so the outcomes can be unit-tested without the
 * host.
 */

/** Just the fields of the Secret DELETE response the outcome depends on. */
export interface SecretDeleteResponse {
  ok: boolean;
  status: number;
  statusText: string;
  /** The Kubernetes Status `message` from the response body, when it has one. */
  message?: string;
}

export interface CertificateCascadeDeps {
  /** Deletes the Certificate; rejects when the API refuses it. */
  deleteCertificate: () => Promise<void>;
  /** Sends the Secret DELETE and returns its response without throwing on 4xx/5xx. */
  deleteSecretResponse: () => Promise<SecretDeleteResponse>;
  notifyError: (message: string) => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function runCertificateCascadeDelete(
  ref: { namespace: string; name: string; secretName?: string },
  deps: CertificateCascadeDeps,
): Promise<void> {
  const { namespace: ns, name, secretName } = ref;

  try {
    await deps.deleteCertificate();
  } catch (err) {
    deps.notifyError(`Failed to delete Certificate "${ns}/${name}": ${errorMessage(err)}`);
    return;
  }

  if (!secretName) return;

  const stayed = `Deleted Certificate "${ns}/${name}", but its Secret "${secretName}" was not deleted`;
  try {
    const res = await deps.deleteSecretResponse();
    if (!res.ok && res.status !== 404) {
      // Prefer the Status message (statusText is empty over HTTP/2).
      const detail = res.message
        ? `: ${res.message}`
        : ` (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""})`;
      deps.notifyError(`${stayed}${detail}.`);
    }
  } catch (err) {
    deps.notifyError(`${stayed}: ${errorMessage(err)}.`);
  }
}
