/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * The "Issuance" section of the four details panels: one row per object of the
 * issuance chain, in order, with its state and (as the row's title) its
 * message. It loads and watches the four stores itself — the panels never
 * opened a store before, so the old owned-object rows only filled in after the
 * matching list page had been visited, and then went stale.
 *
 * Whether a kind could be read comes from `loadErrors` of its store, read while
 * the component renders, so it follows every load of the store, also one that a
 * list page starts.
 */

import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { useEffect } from "react";
import { Certificate, CertificateRequest, Challenge, ClusterIssuer, Issuer, Order } from "../../common/api";
import {
  acmeStateLabel,
  getCertReqStatus,
  getCertSpec,
  getCertStatus,
  getChallengeStatus,
  getClusterIssuerType,
  getIssuerType,
  getOrderStatus,
  isCertReady,
  isCertReqApproved,
  isCertReqDenied,
  isCertReqReady,
  isClusterIssuerReady,
  isIssuerReady,
} from "../../common/api/accessors";
import {
  type CertFacts,
  type Explanation,
  explainIssuance,
  type IssuanceInput,
  type IssuanceStep,
  type KnownStep,
  type OrderFacts,
  type RequestFacts,
} from "./explain-issuance";
import {
  buildIssuanceChain,
  CHAIN_KINDS,
  type ChainKind,
  type ChainNode,
  type ChainSources,
} from "./issuance-chain-walk";
import { loadFailureText } from "./read-failure";
import { certReqSelfLink, certSelfLink, challengeSelfLink, orderSelfLink } from "./resource-link";

type AnyObj = Renderer.K8sApi.KubeObject;
type Store = Renderer.K8sApi.KubeObjectStore<AnyObj>;

/**
 * Passed to every load and watch, although the errors are read from
 * `loadErrors`: without a callback a refused list resets the store, which the
 * list pages share.
 */
const onLoadFailure = () => {};

const REVISION_ANNOTATION = "cert-manager.io/certificate-revision";

const STORES: Record<ChainKind, () => Store> = {
  Certificate: () => Certificate.getStore<AnyObj, Store>(),
  CertificateRequest: () => CertificateRequest.getStore<AnyObj, Store>(),
  Order: () => Order.getStore<AnyObj, Store>(),
  Challenge: () => Challenge.getStore<AnyObj, Store>(),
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

function issuerSelfLink(kind: string, ns: string, name: string): string {
  return kind === "ClusterIssuer"
    ? `/apis/cert-manager.io/v1/clusterissuers/${name}`
    : `/apis/cert-manager.io/v1/namespaces/${ns}/issuers/${name}`;
}

/**
 * Builds the raw facts of the chain for explainIssuance: the Certificate, the
 * request at revision+1 and, under it, the Order with its Challenges, matched
 * by uid. What concerns the issuer, and what could not be read, comes from the
 * component.
 */
function issuanceInput(
  cert: AnyObj,
  ns: string,
  requests: AnyObj[],
  orders: AnyObj[],
  challenges: AnyObj[],
  rest: Pick<IssuanceInput, "issuer" | "withoutOrder" | "unreadable">,
): IssuanceInput {
  const certStatus = getCertStatus(cert);
  const certificate: CertFacts = {
    revision: certStatus.revision,
    lastFailureTime: certStatus.lastFailureTime,
    failedIssuanceAttempts: certStatus.failedIssuanceAttempts,
    conditions: certStatus.conditions ?? [],
    selfLink: certSelfLink(ns, cert.getName()),
  };

  const certUid = cert.getId();
  const targetRevision = (certificate.revision ?? 0) + 1;
  const requestObj = requests.find((r) => ownerUids(r).includes(certUid) && revisionOf(r) === targetRevision);

  let request: RequestFacts | undefined;
  let order: OrderFacts | undefined;

  if (requestObj) {
    const reqStatus = getCertReqStatus(requestObj);
    request = {
      conditions: reqStatus.conditions ?? [],
      failureTime: reqStatus.failureTime,
      selfLink: certReqSelfLink(ns, requestObj.getName()),
    };

    const orderObj = orders.find((o) => ownerUids(o).includes(requestObj.getId()));
    if (orderObj) {
      const orderStatus = getOrderStatus(orderObj);
      order = {
        state: orderStatus.state,
        reason: orderStatus.reason,
        selfLink: orderSelfLink(ns, orderObj.getName()),
        challenges: challenges
          .filter((ch) => ownerUids(ch).includes(orderObj.getId()))
          .map((ch) => {
            const s = getChallengeStatus(ch);
            return { state: s.state, reason: s.reason, selfLink: challengeSelfLink(ns, ch.getName()) };
          }),
      };
    }
  }

  return { certificate, request, order, ...rest };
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

const STATE_LABEL: Record<KnownStep["state"], string> = {
  failed: "Failed at",
  blocked: "Blocked at",
  waiting: "Waiting at",
};

function StepLink({ step, link }: { step: IssuanceStep; link: string }) {
  return (
    <button
      type="button"
      onClick={() => Renderer.Navigation.showDetails(link, false)}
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
      {step}
    </button>
  );
}

/** The "why is it stuck" rows, shown above the chain for a not-Ready Certificate. */
function IssuanceExplanation({ explanation }: { explanation: Explanation }) {
  return (
    <>
      {explanation.state === "unknown" ? (
        <Renderer.Component.DrawerItem name="Cause">unknown</Renderer.Component.DrawerItem>
      ) : (
        <Renderer.Component.DrawerItem name={STATE_LABEL[explanation.state]}>
          <StepLink step={explanation.step} link={explanation.link} />
        </Renderer.Component.DrawerItem>
      )}

      {explanation.unread?.map(({ step, reason }) => (
        <Renderer.Component.DrawerItem key={step} name="Not read">
          {`${step}: ${reason}`}
        </Renderer.Component.DrawerItem>
      ))}

      {explanation.state === "unknown" ? (
        explanation.reported && (
          <Renderer.Component.DrawerItem name="Reported">
            {`${explanation.reported} (by the ${explanation.reportedBy})`}
          </Renderer.Component.DrawerItem>
        )
      ) : (
        <>
          <Renderer.Component.DrawerItem name="Reported">
            {explanation.reported ?? (explanation.pointToEvents ? "none reported — see its Events" : "none reported")}
          </Renderer.Component.DrawerItem>

          <Renderer.Component.DrawerItem name="Next step">{explanation.nextStep}</Renderer.Component.DrawerItem>
        </>
      )}

      {explanation.lastFailureTime && (
        <Renderer.Component.DrawerItem name="Last failure">
          <Renderer.Component.LocaleDate date={explanation.lastFailureTime} />
        </Renderer.Component.DrawerItem>
      )}

      {explanation.state !== "unknown" && explanation.nextAttempt && (
        <Renderer.Component.DrawerItem name="Next attempt">
          <Renderer.Component.LocaleDate date={explanation.nextAttempt} /> (cert-manager default)
        </Renderer.Component.DrawerItem>
      )}
    </>
  );
}

/**
 * Loads a store for one namespace, then watches it until the controller aborts.
 * `loadAll` never rejects: a failure is in `loadErrors`, and an aborted load
 * resolves without one.
 */
function loadAndWatch(store: Store, ns: string, abort: AbortController): void {
  void store.loadAll({ namespaces: [ns], reqInit: { signal: abort.signal }, onLoadFailure }).then(() => {
    if (!abort.signal.aborted) store.subscribe({ abortController: abort, onLoadFailure });
  });
}

export const IssuanceChain = observer(function IssuanceChain({ object, kind }: { object: AnyObj; kind: ChainKind }) {
  const ns = object.getNs() ?? "";
  const currentUid = object.getId();

  // getStore() throws until the CRD is registered, so resolve it while
  // rendering; an unresolved kind is simply not served.
  const stores: Partial<Record<ChainKind, Store>> = {};
  for (const k of CHAIN_KINDS) {
    try {
      stores[k] = STORES[k]();
    } catch {
      // not served
    }
  }

  const servedKey = CHAIN_KINDS.filter((k) => stores[k]).join(",");

  useEffect(() => {
    // The controller is created inside the effect, never in a ref: StrictMode's
    // first cleanup must abort only its own run, not the second's requests.
    const abort = new AbortController();

    for (const k of CHAIN_KINDS) {
      const store = stores[k];
      if (store) loadAndWatch(store, ns, abort);
    }

    return () => abort.abort();
    // Keyed on the namespace and which kinds are served; the stores are the
    // host's singletons, so a new drawer instance does not reload.
  }, [ns, servedKey]);

  // The issuer, for the "why stuck" explanation on a not-Ready Certificate: only
  // a cert-manager.io issuer group (empty or that) has an issuer object here.
  const issuerRef = kind === "Certificate" ? getCertSpec(object).issuerRef : undefined;
  const issuerGroup = issuerRef?.group ?? "";
  const getIssuerStore =
    issuerRef && (issuerGroup === "" || issuerGroup === "cert-manager.io")
      ? issuerRef.kind === "ClusterIssuer"
        ? () => ClusterIssuer.getStore<AnyObj, Store>()
        : () => Issuer.getStore<AnyObj, Store>()
      : undefined;
  let issuerStore: Store | undefined;
  if (getIssuerStore) {
    try {
      issuerStore = getIssuerStore();
    } catch {
      // not served
    }
  }
  const issuerKey = issuerStore && issuerRef ? `${issuerRef.kind}/${issuerRef.name}` : "";

  useEffect(() => {
    if (!issuerStore) return;
    const abort = new AbortController();
    loadAndWatch(issuerStore, ns, abort);
    return () => abort.abort();
  }, [ns, issuerKey]);

  const sources = CHAIN_KINDS.reduce((acc, k) => {
    const store = stores[k];
    const nodes = store ? store.getAllByNs(ns).map((obj) => toNode(k, obj)) : [];
    // Always include the current object, so the chain shows it before its store has loaded.
    if (k === kind && !nodes.some((n) => n.uid === currentUid)) nodes.push(toNode(k, object));
    const failure = store && loadFailureText(store);
    acc[k] = { nodes, readable: !!store && !failure, failure, served: !!store };
    return acc;
  }, {} as ChainSources);

  const steps = buildIssuanceChain(currentUid, sources);
  if (steps.length === 0) return null;

  // Why a not-Ready Certificate is stuck. Only the Certificate panel shows it.
  let explanation: Explanation | null = null;
  if (kind === "Certificate" && !isCertReady(object)) {
    let issuer: IssuanceInput["issuer"];
    // A third-party issuer group never makes an Order.
    let withoutOrder = Boolean(issuerRef && !getIssuerStore);
    if (issuerStore && issuerRef) {
      const isClusterIssuer = issuerRef.kind === "ClusterIssuer";
      const candidates = isClusterIssuer ? issuerStore.items : issuerStore.getAllByNs(ns);
      const found = candidates.find((o) => o.getName() === issuerRef.name);
      if (found) {
        issuer = {
          ready: isClusterIssuer ? isClusterIssuerReady(found) : isIssuerReady(found),
          readyMessage: readyMessage(found),
          selfLink: issuerSelfLink(issuerRef.kind, ns, issuerRef.name),
        };
        withoutOrder = (isClusterIssuer ? getClusterIssuerType(found) : getIssuerType(found)) !== "ACME";
      }
    }

    explanation = explainIssuance(
      issuanceInput(
        object,
        ns,
        stores.CertificateRequest?.getAllByNs(ns) ?? [],
        stores.Order?.getAllByNs(ns) ?? [],
        stores.Challenge?.getAllByNs(ns) ?? [],
        {
          issuer,
          withoutOrder,
          unreadable: {
            CertificateRequest: sources.CertificateRequest.failure,
            Order: sources.Order.failure,
            Challenge: sources.Challenge.failure,
            Issuer: issuerStore && loadFailureText(issuerStore),
          },
        },
      ),
      Date.now(),
    );
  }

  return (
    <>
      <Renderer.Component.DrawerTitle>Issuance</Renderer.Component.DrawerTitle>
      {explanation && <IssuanceExplanation explanation={explanation} />}
      {steps.map((step) =>
        "unavailable" in step ? (
          <Renderer.Component.DrawerItem key={`${step.kind}-unavailable`} name={KIND_LABEL[step.kind]}>
            <span style={{ opacity: 0.7 }}>{step.failure}</span>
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
