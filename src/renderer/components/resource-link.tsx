/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Self-link builders for the cert-manager kinds, used by the issuance chain to
 * open an object in the detail drawer with Renderer.Navigation.showDetails.
 */

export function certSelfLink(ns: string, name: string): string {
  return `/apis/cert-manager.io/v1/namespaces/${ns}/certificates/${name}`;
}

export function certReqSelfLink(ns: string, name: string): string {
  return `/apis/cert-manager.io/v1/namespaces/${ns}/certificaterequests/${name}`;
}

export function orderSelfLink(ns: string, name: string): string {
  return `/apis/acme.cert-manager.io/v1/namespaces/${ns}/orders/${name}`;
}

export function challengeSelfLink(ns: string, name: string): string {
  return `/apis/acme.cert-manager.io/v1/namespaces/${ns}/challenges/${name}`;
}
