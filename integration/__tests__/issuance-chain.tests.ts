/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// A session of its own for issue #12: a full issuance chain whose objects are
// linked by their real uids. With only the Certificates page opened, the
// request, order and challenge stores are empty until the Certificate's details
// load them, so this proves the Issuance section loads the chain itself.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  appReady,
  certManagerVersion,
  connectApp,
  detailsDrawer,
  detailsItemValue,
  disconnectKindCluster,
  installExtension,
  openKindCluster,
  openListPage,
  patchResource,
  resourceUid,
  setUpCluster,
  storeItemCount,
  tearDownCluster,
  waitForDetailsItem,
} from "./extension-helpers";

import type { Frame } from "playwright";

import type { AppSession } from "./extension-helpers";

const requestsApi = "/apis/cert-manager.io/v1/certificaterequests";
const ordersApi = "/apis/acme.cert-manager.io/v1/orders";
const challengesApi = "/apis/acme.cert-manager.io/v1/challenges";

describe.skipIf(!(await appReady({ cluster: true })))(`issuance chain with cert-manager ${certManagerVersion}`, () => {
  let session: AppSession | undefined;
  let frame: Frame;

  beforeAll(
    async () => {
      session = await connectApp();
      await disconnectKindCluster(session);
      setUpCluster();

      // Wire each child of the chain to its parent's real uid (so the walk
      // matches by uid and the garbage collector keeps them), and give the
      // request its revision.
      patchResource("certificaterequest", "chain-1", {
        metadata: {
          annotations: { "cert-manager.io/certificate-revision": "1" },
          ownerReferences: [
            {
              apiVersion: "cert-manager.io/v1",
              kind: "Certificate",
              name: "chain",
              uid: resourceUid("certificate", "chain"),
            },
          ],
        },
      });
      patchResource("order", "chain-order", {
        metadata: {
          ownerReferences: [
            {
              apiVersion: "cert-manager.io/v1",
              kind: "CertificateRequest",
              name: "chain-1",
              uid: resourceUid("certificaterequest", "chain-1"),
            },
          ],
        },
      });
      patchResource("challenge", "chain-chal", {
        metadata: {
          ownerReferences: [
            {
              apiVersion: "acme.cert-manager.io/v1",
              kind: "Order",
              name: "chain-order",
              uid: resourceUid("order", "chain-order"),
            },
          ],
        },
      });

      await installExtension(session);
      frame = await openKindCluster(session);
    },
    10 * 60 * 1000,
  );

  afterAll(
    async () => {
      let errors: string[] = [];

      try {
        errors = (await session?.stopCollecting()) ?? [];

        if (session) {
          await disconnectKindCluster(session);
        }

        await session?.close();
      } finally {
        tearDownCluster();
      }

      expect(errors).toEqual([]);
    },
    10 * 60 * 1000,
  );

  it("shows the whole chain in the Certificate's details, loading the other stores itself", async () => {
    // Only the Certificates page has been opened, so the other stores are empty.
    expect(await storeItemCount(frame, requestsApi)).toBeLessThanOrEqual(0);
    expect(await storeItemCount(frame, ordersApi)).toBeLessThanOrEqual(0);
    expect(await storeItemCount(frame, challengesApi)).toBeLessThanOrEqual(0);

    const row = await openListPage(frame, "cert-manager-certificates", "chain");

    await row.locator(".TableCell:not(.checkbox)").first().click();
    await waitForDetailsItem(frame, "Certificate Request");

    // The Issuance section lists the whole chain, each object by its own name.
    const drawer = detailsDrawer(frame);

    for (const name of ["chain", "chain-1", "chain-order", "chain-chal"]) {
      await drawer
        .locator(".DrawerItem .value")
        .getByText(name, { exact: true })
        .first()
        .waitFor({ timeout: 60 * 1000 });
    }
  });

  it("explains a stuck not-Ready Certificate by quoting the failed Challenge", async () => {
    // Drive the chain to a failed ACME issuance: the request is approved and
    // pending, its Order is invalid, and its Challenge failed with a reason.
    patchResource(
      "certificaterequest",
      "chain-1",
      {
        status: {
          conditions: [
            { type: "Approved", status: "True", reason: "ApprovedByTest", lastTransitionTime: "2026-06-01T00:00:00Z" },
            {
              type: "Ready",
              status: "False",
              reason: "Pending",
              message: "Waiting on order",
              lastTransitionTime: "2026-06-01T00:00:00Z",
            },
          ],
        },
      },
      { status: true },
    );
    patchResource(
      "order",
      "chain-order",
      { status: { state: "invalid", reason: 'order is in "invalid" state: ' } },
      { status: true },
    );
    patchResource(
      "challenge",
      "chain-chal",
      { status: { state: "invalid", reason: "DNS problem: NXDOMAIN looking up A for chain.example.com" } },
      { status: true },
    );

    const row = await openListPage(frame, "cert-manager-certificates", "chain");

    await row.locator(".TableCell:not(.checkbox)").first().click();
    await waitForDetailsItem(frame, "Failed at");

    expect(await detailsItemValue(frame, "Failed at").textContent()).toContain("Challenge");
    expect(await detailsItemValue(frame, "Reported").textContent()).toContain("DNS problem: NXDOMAIN");
  });
});
