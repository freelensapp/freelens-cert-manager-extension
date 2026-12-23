/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 *
 * The "Used by Ingresses" row of a Certificate: the Ingresses of its namespace
 * that serve its Secret, or why they could not be read. Without a match there
 * is no row.
 */

import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { useEffect } from "react";
import { loadFailureText } from "./read-failure";

interface Props {
  secretName: string | undefined;
  namespace: string | undefined;
}

export const CertificateIngresses = observer(function CertificateIngresses({ secretName, namespace }: Props) {
  const store = Renderer.K8sApi.ingressStore;

  useEffect(() => {
    if (!secretName || !namespace) return;
    // Created inside the effect: StrictMode's first cleanup aborts only its own run.
    const abort = new AbortController();
    // `loadAll` never rejects; a failure is in `loadErrors`. Without
    // `onLoadFailure` a refused list would reset the store of the host's own
    // Ingresses page.
    void store.loadAll({ namespaces: [namespace], reqInit: { signal: abort.signal }, onLoadFailure: () => {} });
    return () => abort.abort();
    // Keyed on the namespace, not the object: loadAll hands the drawer a new
    // Certificate instance, so keying on it would reload forever.
  }, [secretName, namespace]);

  if (!secretName || !namespace) return null;

  // The declaration makes `spec.tls` required, but an Ingress without TLS has none.
  const users = store
    .getAllByNs(namespace)
    .filter((ingress) => (ingress.spec?.tls ?? []).some((tls) => tls.secretName === secretName));
  // The store may hold the load error of another namespace, so a match counts first.
  const failure = users.length === 0 ? loadFailureText(store) : undefined;

  if (users.length === 0 && !failure) return null;

  return (
    <Renderer.Component.DrawerItem name="Used by Ingresses">
      {failure ? <span style={{ opacity: 0.7 }}>{failure}</span> : users.map((ingress) => ingress.getName()).join(", ")}
    </Renderer.Component.DrawerItem>
  );
});
