/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * "Delete (stuck)" menu item for ACME Orders.
 * Orders can get stuck in a non-valid state when ACME challenge validation
 * fails or times out. Deleting a stuck Order causes cert-manager to retry
 * the issuance from scratch.
 */

import { type Common, Renderer } from "@freelensapp/extensions";
import { Order } from "../../common/api";
import { acmeStateLabel, getOrderStatus } from "../../common/api/accessors";
import { useAccessReview } from "../hooks/use-access-review";
import { orderDeleteReview } from "./access-reviews";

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

    Renderer.Component.ConfirmDialog.open({
      message: `Delete stuck Order "${name}" in namespace "${ns}" (state: ${acmeStateLabel(state)})?\n\ncert-manager will retry issuance from scratch.`,
      labelOk: "Delete",
      ok: async () => {
        try {
          const api = (Order.getStore() as OrderStore).api;
          await api.delete({ name, namespace: ns });
        } catch (err) {
          Renderer.Component.Notifications.error(
            `Failed to delete Order "${ns}/${name}": ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    });
  }

  return (
    <Renderer.Component.MenuItem onClick={handleDelete}>
      <Renderer.Component.Icon material="delete_forever" interactive={toolbar} title="Delete (stuck)" />
      <span className="title">Delete (stuck)</span>
    </Renderer.Component.MenuItem>
  );
}
