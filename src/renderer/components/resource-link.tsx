/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * The link that opens the details of another object, used by the issuance chain
 * and the Secret of a Certificate, and the self-link builders for it.
 */

import { Renderer } from "@freelensapp/extensions";

import type { ReactNode } from "react";

interface Props {
  selfLink: string;
  children: ReactNode;
}

/**
 * Opens the details of the object at the self link, whether or not it exists:
 * the host says in the drawer why it cannot show one.
 */
export function ResourceLink({ selfLink, children }: Props) {
  return (
    <button
      type="button"
      // `false` keeps the current list row highlighted when navigating.
      onClick={() => Renderer.Navigation.showDetails(selfLink, false)}
      style={{
        background: "none",
        border: "none",
        padding: 0,
        cursor: "pointer",
        color: "var(--colorLink, #3d90ce)",
        textDecoration: "underline",
        font: "inherit",
      }}
    >
      {children}
    </button>
  );
}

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

export function secretSelfLink(ns: string, name: string): string {
  return `/api/v1/namespaces/${ns}/secrets/${name}`;
}
