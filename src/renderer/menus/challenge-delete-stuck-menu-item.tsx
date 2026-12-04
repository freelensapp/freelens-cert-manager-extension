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
 * Certificate for Force Renew; any other Challenge is deleted with no promise
 * of a retry. A deleted Challenge can wait in Terminating until its solver
 * resources are cleaned up.
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { Challenge, Order } from "../../common/api";
import { getChallengeStatus } from "../../common/api/accessors";
import { useAccessReview } from "../hooks/use-access-review";
import { challengeDeleteReview } from "./access-reviews";
import { orderNameOfChallenge, planChallengeStuckDelete } from "./delete-stuck";
import { openStuckDeleteDialog } from "./stuck-delete-dialog";

import type { ChallengeStore, OrderStore } from "../../common/api";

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

    // Read the parent Order to decide the dialog: its store can be empty or
    // stale, and getStore() throws for a kind the cluster does not serve, so a
    // failed read leaves the Order unknown (a plan with no promise of a retry).
    let order: Order | null = null;
    const orderName = orderNameOfChallenge(challenge);
    if (orderName && ns) {
      try {
        order = await (Order.getStore() as OrderStore).api.get({ name: orderName, namespace: ns });
      } catch {
        order = null;
      }
    }

    const plan = planChallengeStuckDelete(challenge, order);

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
