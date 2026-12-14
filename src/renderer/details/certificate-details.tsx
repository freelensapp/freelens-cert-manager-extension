/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { useEffect, useState } from "react";
import { getCertSpec, getCertStatus } from "../../common/api/accessors";
import { CertificateSecret } from "../components/certificate-secret";
import { IssuanceChain } from "../components/issuance-chain";
import { ValidityBarDetail } from "../components/validity-bar";

import type { Certificate } from "../../common/api";

interface Props {
  object: Certificate;
}

async function loadIngressUsers(secretName: string, ns: string) {
  try {
    const store = Renderer.K8sApi.ingressStore;
    await store.loadAll({ namespaces: [ns] });
    return store.items.filter((ing) => {
      if (ing.getNs() !== ns) return false;
      // The declaration makes `spec.tls` required, but an Ingress without TLS has none.
      return (ing.spec?.tls ?? []).some((t) => t.secretName === secretName);
    });
  } catch {
    return [];
  }
}

export function CertificateDetails({ object: cert }: Props) {
  const spec = getCertSpec(cert);
  const status = getCertStatus(cert);
  const readyMessage = (status.conditions ?? []).find((c) => c.type === "Ready")?.message;
  const dnsNames = spec.dnsNames ?? [];

  const [ingressUsers, setIngressUsers] = useState<Array<{ getName: () => string }>>([]);
  const secretName = spec.secretName;
  const ns = cert.getNs();
  useEffect(() => {
    if (!secretName || !ns) return;
    loadIngressUsers(secretName, ns).then(setIngressUsers);
    // Keyed on the namespace, not the object: loadAll hands the drawer a new
    // Certificate instance, so keying on `cert` would reload forever.
  }, [secretName, ns]);

  return (
    <>
      <Renderer.Component.DrawerTitle>Certificate Details</Renderer.Component.DrawerTitle>
      <Renderer.Component.DrawerItem name="Secret Name">{spec.secretName ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Common Name">{spec.commonName ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="DNS Names">
        {dnsNames.length > 0 ? dnsNames.join(", ") : "-"}
      </Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Issuer">
        {spec.issuerRef ? `${spec.issuerRef.kind}/${spec.issuerRef.name}` : "-"}
      </Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Duration">{spec.duration ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Renew Before">{spec.renewBefore ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Validity">
        <ValidityBarDetail notBefore={status.notBefore} notAfter={status.notAfter} />
      </Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Not Before">{status.notBefore ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Not After (Expires)">{status.notAfter ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Renewal Time">{status.renewalTime ?? "-"}</Renderer.Component.DrawerItem>

      {readyMessage && <Renderer.Component.DrawerItem name="Message">{readyMessage}</Renderer.Component.DrawerItem>}

      {ingressUsers.length > 0 && (
        <Renderer.Component.DrawerItem name="Used by Ingresses">
          {ingressUsers.map((ing) => ing.getName()).join(", ")}
        </Renderer.Component.DrawerItem>
      )}

      <IssuanceChain object={cert} kind="Certificate" />

      <CertificateSecret secretName={spec.secretName} namespace={cert.getNs()} revision={status.revision} />
    </>
  );
}
