/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * The "Issuance" section of the four details panels: one row per object of the
 * issuance chain, in order, with its state and (as the row's title) its
 * message. It loads and watches the four stores itself — the panels never
 * opened a store before, so the old owned-object rows only filled in after the
 * matching list page had been visited, and then went stale.
 */

import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { useEffect, useState } from "react";
import { Certificate, CertificateRequest, Challenge, Order } from "../../common/api";
import {
  acmeStateLabel,
  getChallengeStatus,
  getOrderStatus,
  isCertReady,
  isCertReqApproved,
  isCertReqDenied,
  isCertReqReady,
} from "../../common/api/accessors";
import {
  buildIssuanceChain,
  CHAIN_KINDS,
  type ChainKind,
  type ChainNode,
  type ChainSources,
} from "./issuance-chain-walk";
import { certReqSelfLink, certSelfLink, challengeSelfLink, orderSelfLink } from "./resource-link";

type AnyObj = Renderer.K8sApi.KubeObject;
type Store = Renderer.K8sApi.KubeObjectStore<AnyObj>;

const REVISION_ANNOTATION = "cert-manager.io/certificate-revision";

const MODELS: Record<ChainKind, { getStore: () => Store }> = {
  Certificate: Certificate as unknown as { getStore: () => Store },
  CertificateRequest: CertificateRequest as unknown as { getStore: () => Store },
  Order: Order as unknown as { getStore: () => Store },
  Challenge: Challenge as unknown as { getStore: () => Store },
};

const KIND_LABEL: Record<ChainKind, string> = {
  Certificate: "Certificate",
  CertificateRequest: "Certificate Request",
  Order: "Order",
  Challenge: "Challenge",
};

interface RawMeta {
  metadata?: { ownerReferences?: Array<{ uid?: string }>; annotations?: Record<string, string> };
}

function ownerUids(obj: AnyObj): string[] {
  return ((obj as RawMeta).metadata?.ownerReferences ?? []).map((r) => r.uid ?? "").filter(Boolean);
}

function revisionOf(obj: AnyObj): number | undefined {
  const raw = (obj as RawMeta).metadata?.annotations?.[REVISION_ANNOTATION];
  if (raw === undefined) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isNaN(n) ? undefined : n;
}

function stateAndMessage(kind: ChainKind, obj: AnyObj): { state?: string; message?: string } {
  switch (kind) {
    case "Certificate":
      return { state: isCertReady(obj) ? "Ready" : "Not Ready", message: readyMessage(obj) };
    case "CertificateRequest":
      return {
        state: isCertReqApproved(obj)
          ? "Approved"
          : isCertReqDenied(obj)
            ? "Denied"
            : isCertReqReady(obj)
              ? "Ready"
              : "Pending",
        message: readyMessage(obj),
      };
    case "Order":
      return { state: acmeStateLabel(getOrderStatus(obj).state), message: getOrderStatus(obj).reason };
    case "Challenge":
      return { state: acmeStateLabel(getChallengeStatus(obj).state), message: getChallengeStatus(obj).reason };
  }
}

function readyMessage(obj: AnyObj): string | undefined {
  const conditions = (obj as { status?: { conditions?: Array<{ type: string; message?: string }> } }).status
    ?.conditions;
  return (conditions ?? []).find((c) => c.type === "Ready")?.message;
}

function selfLinkOf(kind: ChainKind, ns: string, name: string): string {
  switch (kind) {
    case "Certificate":
      return certSelfLink(ns, name);
    case "CertificateRequest":
      return certReqSelfLink(ns, name);
    case "Order":
      return orderSelfLink(ns, name);
    case "Challenge":
      return challengeSelfLink(ns, name);
  }
}

function toNode(kind: ChainKind, obj: AnyObj): ChainNode {
  const ns = obj.getNs() ?? "";
  const name = obj.getName();
  return {
    kind,
    uid: obj.getId(),
    name,
    namespace: ns,
    ownerUids: ownerUids(obj),
    revision: revisionOf(obj),
    ...stateAndMessage(kind, obj),
    selfLink: selfLinkOf(kind, ns, name),
  };
}

function ChainLink({ node, current }: { node: ChainNode; current: boolean }) {
  if (current) {
    return <span style={{ fontWeight: 600 }}>{node.name}</span>;
  }
  return (
    <button
      type="button"
      // `false` keeps the current list row highlighted when navigating.
      onClick={() => Renderer.Navigation.showDetails(node.selfLink, false)}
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
      {node.name}
    </button>
  );
}

export const IssuanceChain = observer(function IssuanceChain({ object, kind }: { object: AnyObj; kind: ChainKind }) {
  const ns = object.getNs() ?? "";
  const currentUid = object.getId();

  // getStore() throws until the CRD is registered, so resolve it while
  // rendering; an unresolved kind is simply not served.
  const stores: Partial<Record<ChainKind, Store>> = {};
  for (const k of CHAIN_KINDS) {
    try {
      stores[k] = MODELS[k].getStore();
    } catch {
      // not served
    }
  }

  const [failed, setFailed] = useState<Partial<Record<ChainKind, boolean>>>({});
  const servedKey = CHAIN_KINDS.filter((k) => stores[k]).join(",");

  useEffect(() => {
    // The controller is created inside the effect, never in a ref: StrictMode's
    // first cleanup must abort only its own run, not the second's requests.
    const abort = new AbortController();
    const disposers: Array<() => void> = [];
    let active = true;

    for (const k of CHAIN_KINDS) {
      const store = stores[k];
      if (!store) continue;
      const onLoadFailure = () => {
        // onLoadFailure keeps a 403 from emptying the shared store (and the open list page).
        if (active) setFailed((f) => ({ ...f, [k]: true }));
      };
      store
        .loadAll({ namespaces: [ns], reqInit: { signal: abort.signal }, onLoadFailure })
        .then(() => {
          if (active && !abort.signal.aborted)
            disposers.push(store.subscribe({ abortController: abort, onLoadFailure }));
        })
        .catch(() => {
          // An aborted loadAll is not a failure.
        });
    }

    return () => {
      active = false;
      abort.abort();
      for (const dispose of disposers) dispose();
    };
    // Keyed on the namespace and which kinds are served; the stores are the
    // host's singletons, so a new drawer instance does not reload.
  }, [ns, servedKey]);

  const sources = CHAIN_KINDS.reduce((acc, k) => {
    const store = stores[k];
    const nodes = store ? store.getAllByNs(ns).map((obj) => toNode(k, obj)) : [];
    // Always include the current object, so the chain shows it before its store has loaded.
    if (k === kind && !nodes.some((n) => n.uid === currentUid)) nodes.push(toNode(k, object));
    acc[k] = { nodes, readable: !!store && !failed[k], served: !!store };
    return acc;
  }, {} as ChainSources);

  const steps = buildIssuanceChain(currentUid, sources);
  if (steps.length === 0) return null;

  return (
    <>
      <Renderer.Component.DrawerTitle>Issuance</Renderer.Component.DrawerTitle>
      {steps.map((step) =>
        "unavailable" in step ? (
          <Renderer.Component.DrawerItem key={`${step.kind}-unavailable`} name={KIND_LABEL[step.kind]}>
            <span style={{ opacity: 0.7 }}>cannot read (no permission)</span>
          </Renderer.Component.DrawerItem>
        ) : (
          <Renderer.Component.DrawerItem key={step.node.uid} name={KIND_LABEL[step.kind]}>
            <span title={step.node.message}>
              <ChainLink node={step.node} current={step.current} />
              {step.node.state ? ` — ${step.node.state}` : ""}
            </span>
          </Renderer.Component.DrawerItem>
        ),
      )}
    </>
  );
});
