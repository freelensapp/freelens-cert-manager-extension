/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Fetches the cert-manager managed TLS Secret and parses the X.509 certificate
 * using @peculiar/x509 (browser-compatible). Shows Subject, SANs, Issuer,
 * Serial Number, Key algorithm, and SHA-256 fingerprint.
 *
 * The Secret is read by name with `secretsApi.get`, not through the shared
 * `secretsStore` (which the extension does not watch, and which a refused list
 * empties for every view). The read repeats when `status.revision` changes, so
 * a renewal updates the panel whether the drawer is open or closed.
 */

import { Renderer } from "@freelensapp/extensions";
import { SubjectAlternativeNameExtension, X509Certificate } from "@peculiar/x509";
import { createElement, useEffect, useState } from "react";

interface X509Info {
  subject: string;
  issuerDN: string;
  serialNumber: string;
  sans: string[];
  keyAlgorithm: string;
  fingerprint: string;
}

async function parseSecret(secretName: string, namespace: string): Promise<X509Info | null> {
  try {
    // Read the one Secret by name. A refused read rejects here and the catch
    // returns null, so the panel shows no X.509 section and nothing else — no
    // Secret list, no notification, no effect on any shared store.
    const secret = await Renderer.K8sApi.secretsApi.get({ name: secretName, namespace });
    const tlsCrt = secret?.data?.["tls.crt"];
    if (!tlsCrt) return null;

    // tls.crt is base64(PEM) — decode once to get the PEM text, then parse.
    // Do NOT re-wrap in PEM headers: that would double-encode the data.
    const pem = atob(tlsCrt);
    const cert = new X509Certificate(pem);

    // Key algorithm string
    const alg = cert.publicKey.algorithm;
    let keyAlgorithm = alg.name;
    if ("namedCurve" in alg) keyAlgorithm = `${alg.name} (${(alg as EcKeyAlgorithm).namedCurve})`;
    else if ("modulusLength" in alg) keyAlgorithm = `${alg.name}-${(alg as RsaKeyAlgorithm).modulusLength}`;

    // SANs, as "DNS:example.com", "IP:1.2.3.4"
    const sanExt = cert.getExtension(SubjectAlternativeNameExtension);
    const sans = (sanExt?.names.items ?? []).map((name) => `${name.type.toUpperCase()}:${name.value}`);

    // SHA-256 fingerprint — cert.rawData is the DER-encoded certificate bytes
    const hashBuf = await crypto.subtle.digest("SHA-256", cert.rawData);
    const hashArr = Array.from(new Uint8Array(hashBuf));
    const fingerprint = hashArr
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(":")
      .toUpperCase();

    return {
      subject: cert.subject,
      issuerDN: cert.issuer,
      serialNumber: cert.serialNumber,
      sans,
      keyAlgorithm,
      fingerprint,
    };
  } catch {
    return null;
  }
}

/** The fingerprint, which may wrap only between two bytes: `<wbr>` adds nothing to the copied text. */
function Fingerprint({ value }: { value: string }) {
  const parts = value.split(":").flatMap((byte, i) => (i === 0 ? [byte] : [":", createElement("wbr"), byte]));

  return createElement("span", { style: { fontFamily: "monospace", fontSize: "0.8em" } }, ...parts);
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

export function X509Details({ secretName, namespace, revision }: Props) {
  const [info, setInfo] = useState<X509Info | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!secretName || !namespace) return;
    // The flag lives inside the effect, not in a useRef: StrictMode's first
    // cleanup drops only its own run, and a read superseded by a revision
    // change (whose reply may land later) is ignored, so a late older reply
    // never overwrites a newer one.
    let active = true;
    setLoading(true);
    parseSecret(secretName, namespace)
      .then((result) => {
        if (active) setInfo(result);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [secretName, namespace, revision]);

  if (!secretName) return null;
  if (loading) {
    return <Renderer.Component.DrawerItem name="X.509 Details">Loading…</Renderer.Component.DrawerItem>;
  }
  if (!info) return null;

  return (
    <>
      <Renderer.Component.DrawerTitle>X.509 Details</Renderer.Component.DrawerTitle>
      {info.subject && <Renderer.Component.DrawerItem name="Subject">{info.subject}</Renderer.Component.DrawerItem>}

      {info.issuerDN && <Renderer.Component.DrawerItem name="Issuer DN">{info.issuerDN}</Renderer.Component.DrawerItem>}

      {info.sans.length > 0 && (
        <Renderer.Component.DrawerItem name="SANs">{info.sans.join(", ")}</Renderer.Component.DrawerItem>
      )}

      <Renderer.Component.DrawerItem name="Serial Number">{info.serialNumber}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="Key Algorithm">{info.keyAlgorithm}</Renderer.Component.DrawerItem>

      <Renderer.Component.DrawerItem name="SHA-256 Fingerprint">
        <Fingerprint value={info.fingerprint} />
      </Renderer.Component.DrawerItem>
    </>
  );
}
