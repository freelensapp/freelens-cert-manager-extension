/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 4.8 <noreply@anthropic.com>
 *
 * Opens the "Delete (stuck)" confirmation for the plan that
 * `delete-stuck.ts` decided: it deletes the object, or, for a failed Order
 * (or a Challenge of one), opens the owning Certificate so the user can Force
 * Renew there instead. The message is a single element because the dialog's
 * container is a flex row that ignores `\n`.
 */

import { Renderer } from "@freelensapp/extensions";
import { createElement } from "react";
import { certSelfLink } from "../components/resource-link";

import type { StuckDeletePlan } from "./delete-stuck";

export function openStuckDeleteDialog(plan: StuckDeletePlan, onDelete: () => Promise<void>): void {
  const message = createElement(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: "0.5em" } },
    ...plan.lines.map((line, i) => createElement("p", { key: i, style: { margin: 0 } }, line)),
  );

  Renderer.Component.ConfirmDialog.open({
    message,
    labelOk: plan.labelOk,
    ok: async () => {
      if (plan.action === "open-certificate" && plan.certificate) {
        Renderer.Navigation.showDetails(certSelfLink(plan.certificate.namespace, plan.certificate.name));
        return;
      }
      await onDelete();
    },
  });
}
