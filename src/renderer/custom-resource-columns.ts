/**
 * The printer columns of the CRDs that the host does not show, because the
 * details panels of the extension show the same.
 *
 * The host shows every printer column of a custom resource but `Age` in its
 * details, next to the panels, as a raw value. A column that is not named here
 * stays as the host shows it: `Approved`, `Denied`, `Ready` and `Requester` of
 * CertificateRequest, and `Ready` of Issuer and ClusterIssuer, which no panel
 * shows as such.
 *
 * The host ignores a name that the CRD does not have, such as `Expiration`
 * before cert-manager v1.22, so custom-resource-columns.test.ts compares the
 * names with the CRDs.
 */

import { Renderer } from "@freelensapp/extensions";
import { Certificate, CertificateRequest, Challenge, ClusterIssuer, Issuer, Order } from "../common/api";

import type { Common } from "@freelensapp/extensions";

const hidden = { hidden: true } as const;

export const customResourceColumns: Common.Types.CustomResourceColumnsRegistration[] = [
  Renderer.K8sApi.columnsFor(Certificate, {
    columns: { Ready: hidden, Secret: hidden, Issuer: hidden, Status: hidden, Expiration: hidden },
  }),
  Renderer.K8sApi.columnsFor(CertificateRequest, {
    columns: { Issuer: hidden, Status: hidden },
  }),
  Renderer.K8sApi.columnsFor(Issuer, {
    columns: { Status: hidden },
  }),
  Renderer.K8sApi.columnsFor(ClusterIssuer, {
    columns: { Status: hidden },
  }),
  Renderer.K8sApi.columnsFor(Order, {
    columns: { State: hidden, Issuer: hidden, Reason: hidden },
  }),
  Renderer.K8sApi.columnsFor(Challenge, {
    columns: { State: hidden, Domain: hidden, Reason: hidden },
  }),
];
