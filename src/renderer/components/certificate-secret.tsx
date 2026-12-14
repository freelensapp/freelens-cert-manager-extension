/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 * Co-Author: Claude Opus 5.5 <noreply@anthropic.com>
 *
 * Reads the TLS Secret of a Certificate and shows its certificates with
 * `Renderer.Component.SecretCertificates` of the host, the section of the
 * host's own Secret details: it sends the PEM certificate blocks of the data
 * to the main process, which parses them, and renders a "Certificates" title
 * and one block per certificate of every key, `ca.crt` included.
 *
 * The Secret is read by name with `secretsApi.get`, not through the shared
 * `secretsStore` (which the extension does not watch, and which a refused list
 * empties for every view). The read repeats when `status.revision` changes, so
 * a renewal updates the panel whether the drawer is open or closed.
 */

import { Renderer } from "@freelensapp/extensions";
import { useEffect, useState } from "react";

type SecretData = Partial<Record<string, string>>;

interface SecretRead {
  /** `<namespace>/<name>` of the Secret the data belongs to. */
  key: string;
  data: SecretData;
}

interface Props {
  secretName: string | undefined;
  namespace: string | undefined;
  /**
   * `status.revision` of the Certificate. cert-manager increments it after it
   * writes the new certificate to the Secret, so re-reading on it reflects the
   * current Secret; `Issuing` flips earlier and would read the old one.
   */
  revision: number | undefined;
}

export function CertificateSecret({ secretName, namespace, revision }: Props) {
  const [read, setRead] = useState<SecretRead | null>(null);
  const key = secretName && namespace ? `${namespace}/${secretName}` : undefined;

  useEffect(() => {
    if (!secretName || !namespace) return;
    // The flag lives inside the effect, not in a useRef: StrictMode's first
    // cleanup drops only its own run, and a read superseded by a revision
    // change (whose reply may land later) is ignored, so a late older reply
    // never overwrites a newer one.
    let active = true;
    const readKey = `${namespace}/${secretName}`;
    Renderer.K8sApi.secretsApi
      .get({ name: secretName, namespace })
      .then(
        (secret) => (secret ? { key: readKey, data: secret.data ?? {} } : null),
        // A refused read renders nothing, with no notification and no effect
        // on any shared store.
        () => null,
      )
      .then((result) => {
        if (active) setRead(result);
      });
    return () => {
      active = false;
    };
  }, [secretName, namespace, revision]);

  // Until the Secret of this Certificate is read, nothing: the data of the
  // previous read is shown only while it belongs to the same Secret, so a
  // renewal does not blank the section, and another Certificate never shows
  // the certificates of the one before.
  if (!key || !read || read.key !== key) return null;

  return <Renderer.Component.SecretCertificates data={read.data} />;
}
