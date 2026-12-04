/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * "Delete (stuck)" menu item for ACME Orders.
 * It appears for an Order that is not `valid` or `ready`. The dialog follows
 * the state: deleting a `pending` or `processing` Order makes cert-manager
 * create a new one, while deleting a failed Order (`invalid`, `expired`,
 * `errored`) restarts nothing — so for a failed Order owned by a
 * CertificateRequest the dialog instead opens its Certificate, where Force
 * Renew starts a new attempt.
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { Order } from "../../common/api";
import { getOrderStatus } from "../../common/api/accessors";
import { useAccessReview } from "../hooks/use-access-review";
import { orderDeleteReview } from "./access-reviews";
import { planOrderStuckDelete } from "./delete-stuck";
import { openStuckDeleteDialog } from "./stuck-delete-dialog";

import type { OrderStore } from "../../common/api";

type Props = Common.Types.KubeObjectMenuItemProps<Order>;

export function OrderDeleteStuckMenuItem({ object: order, toolbar }: Props) {
  // The hook runs before the early return, so the order of hooks never changes.
  const decision = useAccessReview(orderDeleteReview(order));
  const state = getOrderStatus(order).state;
  const isStuck = state && state !== "valid" && state !== "ready";

  if (!isStuck || decision === "denied") return null;

  function handleDelete() {
    const ns = order.getNs();
    const name = order.getName();
    const plan = planOrderStuckDelete(order);

    openStuckDeleteDialog(plan, async () => {
      try {
        const api = (Order.getStore() as OrderStore).api;
        await api.delete({ name, namespace: ns });
      } catch (err) {
        Renderer.Component.Notifications.error(
          `Failed to delete Order "${ns}/${name}": ${err instanceof Error ? err.message : String(err)}`,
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
