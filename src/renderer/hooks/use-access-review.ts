/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Posts a SelfSubjectAccessReview and reports whether the current user may do
 * an action, so a menu item or a + button can hide what the user cannot do.
 *
 * - A `null`/empty input means the review does not apply (e.g. a non
 *   cert-manager issuer group), and counts as allowed — nothing is hidden.
 * - A list of attributes is an OR: allowed when any is allowed. Approval needs
 *   the `approve` verb on the issuer's signer, granted by its exact name or by
 *   a wildcard, so both are posted and either is enough.
 * - Only a decided "denied" hides an item. While the review is loading, or if
 *   it fails, nothing is hidden.
 * - Reviews are cached for a minute, keyed on their attributes, and the hook
 *   re-posts when the review changes (the drawer reuses one item across
 *   objects), so it is called before any early return in the item.
 */

import { Renderer } from "@freelensapp/extensions";
import { useEffect, useState } from "react";

export interface ResourceAttributes {
  group?: string;
  resource: string;
  subresource?: string;
  verb: string;
  namespace?: string;
  name?: string;
}

export type AccessDecision = "loading" | "allowed" | "denied" | "unknown";

export type AccessReviewInput = ResourceAttributes | ResourceAttributes[] | null | undefined;

type ReviewOutcome = boolean | "error";

const SELF_SUBJECT_ACCESS_REVIEWS = "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews";
const TTL_MS = 60_000;

const cache = new Map<string, { at: number; result: Promise<boolean> }>();

/** Test-only: drop the cached reviews between cases. */
export function clearAccessReviewCache(): void {
  cache.clear();
}

export function reviewKey(a: ResourceAttributes): string {
  return [a.group ?? "", a.resource, a.subresource ?? "", a.verb, a.namespace ?? "", a.name ?? ""].join(":");
}

/** Combines the per-review outcomes once they have all settled. */
export function combineDecision(outcomes: ReviewOutcome[]): Exclude<AccessDecision, "loading"> {
  if (outcomes.length === 0) return "allowed";
  if (outcomes.some((o) => o === true)) return "allowed";
  if (outcomes.every((o) => o === false)) return "denied";
  return "unknown";
}

async function postAccessReview(attributes: ResourceAttributes): Promise<boolean> {
  const cluster = Renderer.Catalog.getActiveCluster();
  if (!cluster) throw new Error("No active cluster");
  const api = Renderer.K8sApi.KubeJsonApi.forCluster(cluster.id);
  const review = await api.post(SELF_SUBJECT_ACCESS_REVIEWS, {
    data: {
      apiVersion: "authorization.k8s.io/v1",
      kind: "SelfSubjectAccessReview",
      spec: { resourceAttributes: { ...attributes } },
    },
  });
  return Boolean((review as { status?: { allowed?: boolean } } | null)?.status?.allowed);
}

function reviewAllowed(attributes: ResourceAttributes): Promise<boolean> {
  const key = reviewKey(attributes);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.result;

  const result = postAccessReview(attributes);
  cache.set(key, { at: Date.now(), result });
  // A failed review must not stick, so a later mount can retry it.
  result.catch(() => {
    if (cache.get(key)?.result === result) cache.delete(key);
  });
  return result;
}

function normalize(input: AccessReviewInput): ResourceAttributes[] {
  if (input == null) return [];
  return Array.isArray(input) ? input : [input];
}

export function useAccessReview(input: AccessReviewInput): AccessDecision {
  const list = normalize(input);
  const key = list.map(reviewKey).join("|");
  const [decision, setDecision] = useState<AccessDecision>(list.length === 0 ? "allowed" : "loading");

  useEffect(() => {
    if (list.length === 0) {
      setDecision("allowed");
      return;
    }
    let active = true;
    setDecision("loading");
    Promise.all(
      list.map((attributes) =>
        reviewAllowed(attributes).then(
          (v): ReviewOutcome => v,
          (): ReviewOutcome => "error",
        ),
      ),
    ).then((outcomes) => {
      if (active) setDecision(combineDecision(outcomes));
    });
    return () => {
      active = false;
    };
    // `list` is rebuilt from the same attributes `key` serializes; exhaustive
    // deps is off in this repo, and keying on `key` is the intended trigger.
  }, [key]);

  return decision;
}
