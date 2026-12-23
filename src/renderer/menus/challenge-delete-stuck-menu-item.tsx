/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * "Delete (stuck)" menu item for ACME Challenges.
 * It appears for a Challenge that is not `valid`. The dialog follows the state
 * of the Challenge and of its parent Order, read when the item is clicked:
 * a Challenge under an Order still working is recreated by that Order; a
 * Challenge of a failed Order (`invalid`, `expired`, `errored`) restarts
 * nothing, so for one owned through a CertificateRequest the dialog opens its
 * Certificate for Force Renew; for a Challenge whose Order is gone it says that
 * nothing recreates the Challenge; any other Challenge, one whose Order could
 * not be read included, is deleted with no promise of a retry. A deleted Challenge can wait in Terminating until its solver
 * resources are cleaned up.
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { Challenge, Order } from "../../common/api";
import { getChallengeStatus } from "../../common/api/accessors";
import { readFailureText } from "../components/read-failure";
import { useAccessReview } from "../hooks/use-access-review";
import { challengeDeleteReview } from "./access-reviews";
import { orderNameOfChallenge, type ParentOrder, planChallengeStuckDelete } from "./delete-stuck";
import { openStuckDeleteDialog } from "./stuck-delete-dialog";

import type { ChallengeStore, OrderStore } from "../../common/api";

/** Reads the Order by name: its store can be empty or stale. */
async function readParentOrder(name: string, namespace: string): Promise<ParentOrder> {
  try {
    // getStore() throws for a kind the cluster does not serve.
    const order = await (Order.getStore() as OrderStore).api.get({ name, namespace });

    return order ? { order } : { name, failure: readFailureText(undefined) };
  } catch (error) {
    return Renderer.K8sApi.getStatusCode(error) === 404 ? { gone: name } : { name, failure: readFailureText(error) };
  }
}

type Props = Common.Types.KubeObjectMenuItemProps<Challenge>;

export function ChallengeDeleteStuckMenuItem({ object: challenge, toolbar }: Props) {
  // The hook runs before the early return, so the order of hooks never changes.
  const decision = useAccessReview(challengeDeleteReview(challenge));
  const state = getChallengeStatus(challenge).state;
  const isStuck = state && state !== "valid";

  if (!isStuck || decision === "denied") return null;

  async function handleDelete() {
    const ns = challenge.getNs();
    const name = challenge.getName();

    const orderName = orderNameOfChallenge(challenge);
    const parent = orderName && ns ? await readParentOrder(orderName, ns) : null;
    const plan = planChallengeStuckDelete(challenge, parent);

    openStuckDeleteDialog(plan, async () => {
      try {
        const api = (Challenge.getStore() as ChallengeStore).api;
        await api.delete({ name, namespace: ns });
      } catch (err) {
        Renderer.Component.Notifications.error(
          `Failed to delete Challenge "${ns}/${name}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
  }

  return (
    <Renderer.Component.MenuItem onClick={handleDelete}>
      <Renderer.Component.Icon material="delete_forever" interactive={toolbar} title="Delete (stuck)" />
      <span className="title">Delete (stuck)</span>
    </Renderer.Component.MenuItem>
  );
}
