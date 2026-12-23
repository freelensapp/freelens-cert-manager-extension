/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// One session with the CRDs of the six kinds of one cert-manager release,
// TEST_CERT_MANAGER_VERSION or the one the types follow, and a test object of
// each kind, without the controller. The session disconnects the kind cluster,
// sets up the CRDs, connects the cluster again, so that the app reads the CRDs
// anew, and leaves the cluster disconnected; it does not depend on another test
// file having run.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  appReady,
  certManagerVersion,
  certTileStyle,
  clickCertTile,
  clickMenuItem,
  conditionTransitionTime,
  confirmDialog,
  connectApp,
  createFrom,
  detailsDrawer,
  detailsItemValue,
  detailsObjectLink,
  disconnectKindCluster,
  drawerItemValue,
  expectDetailsApiVersion,
  expectToolbarIconOnly,
  hostDetailsItemNames,
  installExtension,
  openDetails,
  openKindCluster,
  openListPage,
  openRowMenu,
  patchResource,
  resourceExists,
  resourceSource,
  resourceUid,
  searchList,
  secretCertificate,
  secretCertificatesSection,
  setUpCluster,
  sortAscendingBy,
  tearDownCluster,
  testNamespace,
  waitForCondition,
  waitForDetailsItem,
  waitForDetailsValue,
  waitForMenuItem,
  waitForRowNames,
  waitForRowOrder,
} from "./extension-helpers";

import type { Frame } from "playwright";

import type { AppSession } from "./extension-helpers";

interface KindView {
  kind: string;
  /** The `id` of the kind's `clusterPages` registration. */
  pageId: string;
  apiVersion: string;
  /** An item that only the extension's details panel shows, not a printer column of the CRD. */
  detailsItem: string;
  /** Its value for the test object. */
  detailsValue: string;
  /** The extension's items in the row menu of the test object. */
  menuItems: string[];
}

const kindViews: KindView[] = [
  {
    kind: "Certificate",
    pageId: "cert-manager-certificates",
    apiVersion: "cert-manager.io/v1",
    detailsItem: "Secret Name",
    detailsValue: "test-tls",
    menuItems: ["Force Renew", "Delete (cascade)", "Edit YAML"],
  },
  {
    kind: "CertificateRequest",
    pageId: "cert-manager-certificate-requests",
    apiVersion: "cert-manager.io/v1",
    detailsItem: "Is CA",
    detailsValue: "No",
    menuItems: ["Approve", "Deny", "Edit YAML"],
  },
  {
    kind: "Issuer",
    pageId: "cert-manager-issuers",
    apiVersion: "cert-manager.io/v1",
    detailsItem: "Type",
    detailsValue: "SelfSigned",
    menuItems: ["Edit YAML"],
  },
  {
    kind: "ClusterIssuer",
    pageId: "cert-manager-cluster-issuers",
    apiVersion: "cert-manager.io/v1",
    detailsItem: "Type",
    detailsValue: "SelfSigned",
    menuItems: ["Edit YAML"],
  },
  {
    kind: "Order",
    pageId: "cert-manager-orders",
    apiVersion: "acme.cert-manager.io/v1",
    detailsItem: "DNS Names",
    detailsValue: "test.example.com",
    menuItems: ["Delete (stuck)", "Edit YAML"],
  },
  {
    kind: "Challenge",
    pageId: "cert-manager-challenges",
    apiVersion: "acme.cert-manager.io/v1",
    detailsItem: "Type",
    detailsValue: "HTTP-01",
    menuItems: ["Delete (stuck)", "Edit YAML"],
  },
];

describe.skipIf(!(await appReady({ cluster: true })))(
  `cert-manager views with cert-manager ${certManagerVersion}`,
  () => {
    let session: AppSession | undefined;
    let frame: Frame;

    beforeAll(
      async () => {
        session = await connectApp();
        await disconnectKindCluster(session);
        setUpCluster();
        await installExtension(session);
        frame = await openKindCluster(session);
      },
      10 * 60 * 1000,
    );

    afterAll(
      async () => {
        let errors: string[] = [];

        try {
          // The errors first: the app refreshes the cluster while it disconnects,
          // and logs errors of its own when the refresh loses the race.
          errors = (await session?.stopCollecting()) ?? [];

          // The cluster then: the app watches the CRDs, and would log errors for
          // CRDs deleted under it.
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

    it.each(kindViews)("lists the $kind test object", async ({ pageId }) => {
      await openListPage(frame, pageId);
    });

    it.each(kindViews)(
      "shows the details of the $kind test object",
      async ({ pageId, apiVersion, detailsItem, detailsValue }) => {
        const row = await openListPage(frame, pageId);

        await openDetails(frame, row, detailsItem);
        await expectDetailsApiVersion(frame, apiVersion);

        expect(await detailsItemValue(frame, detailsItem).textContent()).toBe(detailsValue);
      },
    );

    // Both in one test: the host shows the columns of the CertificateRequest only
    // when it has read the CRDs, so their names prove that those of the
    // Certificate are hidden rather than not known yet.
    it("hides the printer columns that the panels show, and leaves the others to the host", async () => {
      const request = await openListPage(frame, "cert-manager-certificate-requests");

      await openDetails(frame, request, "Is CA");
      expect(await hostDetailsItemNames(frame)).toEqual(expect.arrayContaining(["Approved", "Denied", "Requester"]));

      const certificate = await openListPage(frame, "cert-manager-certificates");

      await openDetails(frame, certificate, "Secret Name");

      const names = await hostDetailsItemNames(frame);

      for (const hidden of ["Ready", "Secret", "Issuer", "Status"]) {
        expect(names).not.toContain(hidden);
      }
    });

    it.each(kindViews)("shows the extension's menu items for the $kind test object", async ({ pageId, menuItems }) => {
      const row = await openListPage(frame, pageId);
      const menu = await openRowMenu(frame, row);

      for (const title of menuItems) {
        await waitForMenuItem(menu, title);
      }

      await frame.locator("body").press("Escape");
    });

    it.each(kindViews)(
      "shows the extension's items as icons in the details toolbar of the $kind test object",
      async ({ pageId, detailsItem, menuItems }) => {
        const row = await openListPage(frame, pageId);

        await openDetails(frame, row, detailsItem);

        for (const title of menuItems) {
          await expectToolbarIconOnly(frame, title);
        }
      },
    );

    // The certificate of test-tls in integration/fixtures/objects.yaml.
    const fixtureSerialNumber = "76BCD21C1385C43C7E6F8A490DDEFD10FF576029";

    it("shows the X.509 data of the Certificate on rows of their own", async () => {
      const row = await openListPage(frame, "cert-manager-certificates");

      await openDetails(frame, row, "Serial Number");

      // The Certificate details have their own "Common Name", "DNS Names",
      // "Issuer" and "Not Before" rows, so each row is looked up in the block
      // of tls.crt that SecretCertificates renders.
      const section = secretCertificatesSection(frame);
      const certificate = secretCertificate(frame, "tls.crt");

      // Each level of drawer items gives a value what is left of the width, and
      // a field nested in another wraps in the middle of its words.
      expect(await detailsDrawer(frame).locator(".DrawerItem .SecretCertificates").count()).toBe(0);
      expect(await section.locator(".DrawerItem .DrawerItem").count()).toBe(0);

      expect(await drawerItemValue(frame, certificate, "Common Name").textContent()).toBe("test.example.com");
      expect(await drawerItemValue(frame, certificate, "DNS Names").textContent()).toBe("test.example.com");
      expect(await drawerItemValue(frame, certificate, "Issuer").textContent()).toBe("test.example.com");
      expect(await drawerItemValue(frame, certificate, "Serial Number").textContent()).toBe(fixtureSerialNumber);
      expect(await drawerItemValue(frame, certificate, "Not Before").textContent()).not.toBe("");
      expect(await drawerItemValue(frame, certificate, "Expires").textContent()).toMatch(/^in /);
    });

    it("opens the Secret from the details of the Certificate, which stays highlighted in the list", async () => {
      const row = await openListPage(frame, "cert-manager-certificates");

      await openDetails(frame, row, "Secret Name");
      await detailsItemValue(frame, "Secret Name").getByRole("button", { name: "test-tls", exact: true }).click();

      // "Type" is an item of the host's Secret details, and not of the Certificate's.
      await waitForDetailsItem(frame, "Type");
      expect(await detailsItemValue(frame, "Type").textContent()).toBe("Opaque");
      expect(await detailsObjectLink(frame)).toBe(`/api/v1/namespaces/${testNamespace}/secrets/test-tls`);
      expect(await row.getAttribute("class")).toMatch(/\bselected\b/);
    });

    it("keeps the list and its add button in view under the summary of the Certificates page", async () => {
      await openListPage(frame, "cert-manager-certificates");

      // The main area of the host clips what overflows it, so a page taller than
      // the area hides the bottom of the list and the add button, with no way to
      // scroll to them.
      const main = frame.locator("main");
      const { clientHeight, scrollHeight } = await main.evaluate((el) => ({
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
      }));

      expect(scrollHeight).toBeLessThanOrEqual(clientHeight);

      const inView = await frame.locator(".AddRemoveButtons .add-button").evaluate((button) => {
        const { left, top, width, height } = button.getBoundingClientRect();

        return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });

      expect(inView).toBe(true);
    });

    it("asks for a new issuance of the Certificate, after asking", async () => {
      const row = await openListPage(frame, "cert-manager-certificates");
      const menu = await openRowMenu(frame, row);

      await clickMenuItem(frame, menu, "Force Renew");
      await confirmDialog(frame, "Force Renew");
      await waitForCondition("certificate", "test", "Issuing");
    });

    // cert-manager writes times in whole seconds. It would write a time with a
    // fraction back without it, and its webhook refuses a changed Approved or
    // Denied condition, so the request would never be issued or closed.
    const wholeSeconds = /T\d\d:\d\d:\d\dZ$/;

    it("approves the CertificateRequest, after asking", async () => {
      const row = await openListPage(frame, "cert-manager-certificate-requests");
      const menu = await openRowMenu(frame, row);

      await clickMenuItem(frame, menu, "Approve");
      await confirmDialog(frame, "Approve");
      await waitForCondition("certificaterequest", "test", "Approved");
      expect(conditionTransitionTime("certificaterequest", "test", "Approved")).toMatch(wholeSeconds);
    });

    it("denies the other CertificateRequest, after asking", async () => {
      const row = await openListPage(frame, "cert-manager-certificate-requests", "test-deny");
      const menu = await openRowMenu(frame, row);

      await clickMenuItem(frame, menu, "Deny");
      await confirmDialog(frame, "Deny");
      await waitForCondition("certificaterequest", "test-deny", "Denied");
      expect(conditionTransitionTime("certificaterequest", "test-deny", "Denied")).toMatch(wholeSeconds);
    });

    // A second self-signed certificate (CN=renewed.example.com) and its serial
    // number, written to test-tls to stand in for what a renewal produces.
    const renewedTlsCrt =
      "LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCk1JSUJURENCODZBREFnRUNBZ0VDTUFvR0NDcUdTTTQ5QkFNQ01CNHhIREFhQmdOVkJBTVRFM0psYm1WM1pXUXUKWlhoaGJYQnNaUzVqYjIwd0hoY05Nall3TVRBeE1EQXdNREF3V2hjTk16WXdNVEF4TURBd01EQXdXakFlTVJ3dwpHZ1lEVlFRREV4TnlaVzVsZDJWa0xtVjRZVzF3YkdVdVkyOXRNRmt3RXdZSEtvWkl6ajBDQVFZSUtvWkl6ajBECkFRY0RRZ0FFVVJZQzNPb0srd0FmNk8zT1Y5TmpmTnlHa3dKcjc4SDNKdHBKT0o0WkRFdU1oYUoyY2M4RGZWK0wKRnc3WUhKSkNNZXZlWDFGMGNVRTBzbjNJMWxYVTE2TWlNQ0F3SGdZRFZSMFJCQmN3RllJVGNtVnVaWGRsWkM1bAplR0Z0Y0d4bExtTnZiVEFLQmdncWhrak9QUVFEQWdOSUFEQkZBaUVBMXBjYk1mSWlJemVDaHlBQTZzZjdlNjVoCnA5cjAwdCtBc2FHU29jeGpodWtDSURVNnZMa2o1VXVnZW11cnMrTzlVeWlJZENjL1JDdkNyWlgvcnUzOGllWkoKLS0tLS1FTkQgQ0VSVElGSUNBVEUtLS0tLQ==";
    const renewedSerialNumber = "02";

    it("follows a renewal in the details, drawer open and reopened", async () => {
      const row = await openListPage(frame, "cert-manager-certificates");
      const certificate = secretCertificate(frame, "tls.crt");

      await openDetails(frame, row, "Serial Number");
      expect(await drawerItemValue(frame, certificate, "Serial Number").textContent()).not.toBe(renewedSerialNumber);

      // A renewal, the part of cert-manager: it creates the next request, writes the
      // new certificate to the Secret, then bumps the Certificate's status.revision.
      createFrom(resourceSource("certificaterequest", "test"), {
        name: "test-2",
        annotations: { "cert-manager.io/certificate-revision": "2" },
        ownerReferences: [
          {
            apiVersion: "cert-manager.io/v1",
            kind: "Certificate",
            name: "test",
            uid: resourceUid("certificate", "test"),
            controller: true,
          },
        ],
      });
      patchResource("secret", "test-tls", { data: { "tls.crt": renewedTlsCrt } });
      patchResource("certificate", "test", { status: { revision: 2 } }, { status: true });

      // Drawer open: the panel re-reads on the new revision.
      await waitForDetailsValue(frame, "Serial Number", renewedSerialNumber, certificate);

      // The Issuance section, which watches the requests, links the new one.
      await detailsItemValue(frame, "Certificate Request")
        .getByRole("button", { name: "test-2", exact: true })
        .waitFor({ timeout: 60_000 });

      // Drawer reopened: the serial number is current.
      const reopened = await openListPage(frame, "cert-manager-certificates");

      await openDetails(frame, reopened, "Serial Number");
      expect(await drawerItemValue(frame, certificate, "Serial Number").textContent()).toBe(renewedSerialNumber);
    });

    it("opens the Certificate for a failed Order's Delete (stuck), and deletes a pending one, which comes back", async () => {
      // Make test-stuck a failed Order of Certificate "stuck": own it by a real
      // CertificateRequest (so the garbage collector keeps it), then set invalid.
      patchResource("order", "test-stuck", {
        metadata: {
          ownerReferences: [
            {
              apiVersion: "cert-manager.io/v1",
              kind: "CertificateRequest",
              name: "stuck-1",
              uid: resourceUid("certificaterequest", "stuck-1"),
            },
          ],
        },
      });
      patchResource("order", "test-stuck", { status: { state: "invalid" } }, { status: true });

      // Its Delete (stuck) offers Open Certificate, which opens the Certificate and deletes nothing.
      const stuckRow = await openListPage(frame, "cert-manager-orders", "test-stuck");
      const stuckMenu = await openRowMenu(frame, stuckRow);

      await clickMenuItem(frame, stuckMenu, "Delete (stuck)");
      await confirmDialog(frame, "Open Certificate");
      await waitForDetailsItem(frame, "Secret Name");
      expect(await detailsItemValue(frame, "Secret Name").textContent()).toBe("stuck-tls");

      // The Order is still there.
      await openListPage(frame, "cert-manager-orders", "test-stuck");

      // A pending Order (the base `test`) is deleted.
      const pendingRow = await openListPage(frame, "cert-manager-orders");
      const pendingMenu = await openRowMenu(frame, pendingRow);
      const pendingOrder = resourceSource("order", "test");

      await clickMenuItem(frame, pendingMenu, "Delete (stuck)");
      await confirmDialog(frame, "Delete");
      await pendingRow.waitFor({ state: "detached", timeout: 60_000 });

      // cert-manager creates the Order again, under the same name, and the open
      // list shows it.
      createFrom(pendingOrder, { name: "test" });
      await pendingRow.waitFor({ timeout: 60_000 });
    });

    it("sorts by Validity, filters by the Expired tile, and searches DNS names", async () => {
      await openListPage(frame, "cert-manager-certificates");

      // Validity ascending: expired, soonest to expire, latest, then no notAfter.
      // The Certificates of the other tests have no notAfter either, so only the
      // order of these four is checked.
      await sortAscendingBy(frame, "Validity");
      await waitForRowOrder(frame, ["test-expired", "test-expiring", "test", "test-ca"]);

      // The Expired tile lists only the expired certificate; Total clears it.
      await clickCertTile(frame, "expired");
      await waitForRowNames(frame, ["test-expired"]);

      // The stylesheet of the extension is loaded and wins over that of the host's card.
      const active = await certTileStyle(frame, "expired");
      const inactive = await certTileStyle(frame, "total");

      expect(active.borderColor).not.toBe(inactive.borderColor);
      expect(active.paddingTop).toBe("6px");

      await clickCertTile(frame, "total");

      // Search by a DNS name finds only the matching certificate (the box is debounced).
      await searchList(frame, "expiring.example.com");
      await waitForRowNames(frame, ["test-expiring"]);
      await searchList(frame, "");
    });

    it("reports the Secret that stays when a cascade delete cannot remove it", async () => {
      if (!session) {
        throw new Error("The app is not connected");
      }

      // The policy refuses to delete cascade-tls, so that Secret DELETE is a 422 by design.
      session.ignoreErrors(/status of 422[\s\S]*secrets\/cascade-tls/);

      const row = await openListPage(frame, "cert-manager-certificates", "cascade");
      const menu = await openRowMenu(frame, row);

      await clickMenuItem(frame, menu, "Delete (cascade)");
      await confirmDialog(frame, "Delete");

      // The Certificate is deleted; the Secret stays.
      await row.waitFor({ state: "detached", timeout: 60_000 });
      expect(resourceExists("secret", "cascade-tls")).toBe(true);

      // The notification names the Secret that was not deleted.
      await frame
        .locator(".Notifications")
        .getByText('its Secret "cascade-tls" was not deleted', { exact: false })
        .first()
        .waitFor({ timeout: 60_000 });
    });
  },
);
