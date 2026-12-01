/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 */

import { Renderer } from "@freelensapp/extensions";
import { getCertReqSpec, getCertReqStatus } from "../../common/api/accessors";
import { IssuanceChain } from "../components/issuance-chain";

import type { CertificateRequest } from "../../common/api";

interface Props {
  object: CertificateRequest;
}

export function CertificateRequestDetails({ object: cr }: Props) {
  const spec = getCertReqSpec(cr);
  const status = getCertReqStatus(cr);
  const usages = spec.usages ?? [];
  const readyMessage = (status.conditions ?? []).find((c) => c.type === "Ready")?.message;

  return (
    <>
      <Renderer.Component.DrawerTitle>CertificateRequest Details</Renderer.Component.DrawerTitle>
      <Renderer.Component.DrawerItem name="Issuer">
        {spec.issuerRef ? `${spec.issuerRef.kind}/${spec.issuerRef.name}` : "-"}
      </Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Duration">{spec.duration ?? "-"}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Is CA">{spec.isCA ? "Yes" : "No"}</Renderer.Component.DrawerItem>

      {usages.length > 0 && (
        <Renderer.Component.DrawerItem name="Usages">{usages.join(", ")}</Renderer.Component.DrawerItem>
      )}

      {status.failureTime && (
        <Renderer.Component.DrawerItem name="Failed At">{status.failureTime}</Renderer.Component.DrawerItem>
      )}

      {readyMessage && <Renderer.Component.DrawerItem name="Message">{readyMessage}</Renderer.Component.DrawerItem>}

      <IssuanceChain object={cr} kind="CertificateRequest" />
    </>
  );
}
