/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

// The code the integration test sessions share, after the template's,
// freelensapp/freelens-example-extension. The sessions attach to Freelens
// started with `pnpm dev` from a freelensapp/freelens checkout, over the Chrome
// DevTools Protocol port that script opens, and drive its renderer with
// Playwright. Its name does not match `*.tests.ts`, so Vitest does not collect
// it as a test file.

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { chromium } from "playwright";

import type { Browser, ConsoleMessage, Frame, Locator, Page } from "playwright";

export const extensionName = "@freelensapp/cert-manager-extension";

// The root of this checkout, installed in place and read for the fixtures.
const extensionDir = path.resolve(import.meta.dirname, "..", "..");

// The CDP endpoint of Freelens dev: `pnpm dev` of Freelens starts Electron
// with `--remoteDebuggingPort 9223`.
const cdpUrl = process.env.FREELENS_CDP_URL || "http://127.0.0.1:9223";

// The log of the main process, which CDP does not carry: the output of
// `pnpm dev` of Freelens, or its `lens.log`. Without it only the renderer's
// errors are checked.
const mainLogFile = process.env.FREELENS_MAIN_LOG;

// The kind cluster the sessions run against.
export const kindClusterName = process.env.TEST_KIND_CLUSTER_NAME || "kind";

// The namespace of the namespaced test objects, created by the session.
export const testNamespace = "integration-tests";

// The name of every test object, one of each kind.
export const testObjectName = "test";

const fixturesDir = path.join(extensionDir, "integration", "fixtures");

// The cert-manager release whose CRDs the session applies:
// TEST_CERT_MANAGER_VERSION, or the release the types of the extension follow
// ("Types" in AGENTS.md).
export const certManagerVersion = process.env.TEST_CERT_MANAGER_VERSION || "v1.21.3";

// The CRDs of the six kinds the extension presents, which the release publishes
// in one file. The session applies them and no controller: the views read the
// API, and the test objects need no reconciliation.
const crdNames = [
  "certificates.cert-manager.io",
  "certificaterequests.cert-manager.io",
  "issuers.cert-manager.io",
  "clusterissuers.cert-manager.io",
  "orders.acme.cert-manager.io",
  "challenges.acme.cert-manager.io",
];

const crdsUrl = `https://github.com/cert-manager/cert-manager/releases/download/${certManagerVersion}/cert-manager.crds.yaml`;

// The package name with `@` dropped and `/` turned into `--`
// (`sanitizeExtensionName` in Freelens's `lens-extension.ts`).
const sanitizedExtensionId = extensionName.replace("@", "").replace("/", "--");

// The page that selects the namespace of the test objects: any list page of a
// namespaced kind renders the namespace filter.
const namespacePageId = "cert-manager-certificates";

const viewTimeout = { timeout: 60 * 1000 };

const ansiEscapePattern = /\u001b\[[0-9;]*m/g;

// The Kubernetes proxy of Freelens logs a request that the renderer aborts as
// an error. Freelens dev renders in React.StrictMode, which mounts every view
// twice and aborts the requests of the first mount, so the line comes and goes
// with the timing of a run. It names no request, and says nothing about the
// extension.
const abortedProxyRequestPattern = /proxy_server\.go:\d+\] Error while proxying request: context canceled$/;

// Freelens dev serves the renderer's modules from the Vite dev server through
// a route of its main process, which logs a request that fails as a warning:
// its keep-alive agent at times reuses a socket that the dev server is closing,
// and the request fails with ECONNRESET. The route answers it with a 502, which
// Chromium logs as "Failed to load resource"; such an error is left out when
// the main log has the failed request for its URL. When the module belongs to
// Monaco's editor worker, which a YAML view starts, the worker does not load,
// and Monaco rethrows its `error` event, an `Event` without a stack. Such a
// page error is left out when the main log has a failed request. When the
// module belongs to the cluster frame, the frame does not render, and
// `openKindCluster` loads it again. None of it says anything about the
// extension.
const devFileRouteFailurePattern = /\[DEV-FILE-ROUTE\]: request for (\S+) failed: /;

const badGatewayPattern = /^Failed to load resource: the server responded with a status of 502\b/;

/** The path of a URL, without its query, as the dev file route logs it. */
const urlPath = (url: string) => (URL.canParse(url) ? new URL(url).pathname : url.replace(/[?#].*$/, ""));

/**
 * A connection to Freelens dev, with the errors that either process logs.
 */
export interface AppSession {
  browser: Browser;
  /** The root frame's page, where the catalog and the extensions render. */
  window: Page;
  /** The errors logged so far. */
  errors(): string[];
  /**
   * Leaves out an error a test expects on purpose, such as a request the
   * extension makes that the cluster refuses by design. Match it by its text
   * and URL, not by "Failed to load resource" alone.
   */
  ignoreErrors(pattern: RegExp): void;
  /** The paths of the requests that the dev file route failed so far, in order, one entry per failure. */
  devFileRouteFailures(): string[];
  /** Stops collecting errors; returns every error logged until then. */
  stopCollecting(): Promise<string[]>;
  /** Stops collecting errors, unless stopped already, and closes the connection; returns every error collected. */
  close(): Promise<string[]>;
}

/**
 * Whether Freelens dev answers on its CDP endpoint and the kind cluster is
 * reachable. Outside CI a session skips with a warning otherwise; in CI the
 * run fails, so that a mistake in the workflow does not turn into a silent
 * skip.
 */
export async function appReady({ cluster }: { cluster: boolean }): Promise<boolean> {
  let reason: string | undefined;

  try {
    const response = await fetch(new URL("/json/version", cdpUrl), { signal: AbortSignal.timeout(5000) });

    if (!response.ok) {
      reason = `${cdpUrl} answered ${response.status}`;
    }
  } catch (error) {
    reason = `Freelens dev does not answer on ${cdpUrl}: ${error instanceof Error ? error.message : error}`;
  }

  if (!reason && cluster) {
    if (spawnSync("kubectl", ["--context", `kind-${kindClusterName}`, "get", "--raw", "/readyz"]).status !== 0) {
      reason = `the kind cluster ${kindClusterName} is not reachable`;
    }
  }

  if (!reason) {
    return true;
  }

  if (process.env.CI) {
    throw new Error(`Cannot run the integration tests: ${reason}`);
  }

  console.warn(`Skipping the integration tests: ${reason}`);

  return false;
}

/**
 * Describes the arguments of a console message, read in the page: an `Error`
 * by its stack, an `ErrorEvent` by its message, location and error, another
 * `Event` by its type and target, anything else as JSON.
 */
async function describeConsoleArgs(msg: ConsoleMessage): Promise<string> {
  const descriptions = await Promise.all(
    msg.args().map((arg) =>
      arg
        .evaluate((value) => {
          if (value instanceof Error) {
            return value.stack ?? `${value.name}: ${value.message}`;
          }

          if (value instanceof ErrorEvent) {
            const stack = value.error instanceof Error ? ` ${value.error.stack}` : "";

            return `${value.type} event: ${value.message} (${value.filename}:${value.lineno}:${value.colno})${stack}`;
          }

          if (value instanceof Event) {
            return `${value.type} event of ${value.target?.constructor.name ?? "no target"}`;
          }

          try {
            return JSON.stringify(value) ?? String(value);
          } catch {
            return String(value);
          }
        })
        .catch((error) => `<argument not readable: ${error instanceof Error ? error.message : error}>`),
    ),
  );

  // A message of the browser itself, such as a resource or a worker that
  // failed to load, has no arguments; its time ties it to the main log.
  return descriptions.length
    ? descriptions.join(" ")
    : `<empty message without arguments, at ${new Date(msg.timestamp()).toISOString()}>`;
}

/**
 * Collects the errors of the renderer's console, of every frame, and the
 * lines of the main log written after the session started.
 */
function collectErrors(window: Page) {
  const errorLogs: string[] = [];
  const ignored: RegExp[] = [];
  const pendingDescriptions: Promise<void>[] = [];
  // The thrown `Event`s, kept apart until the main log tells whether the dev
  // file route failed a request.
  const workerLoadErrors: string[] = [];
  // The 502s, kept apart until the main log tells whether the dev file route
  // failed the request for their URL.
  const badGatewayErrors: { path: string; text: string }[] = [];
  // The paths of the requests that the dev file route failed.
  const devFileRouteFailures: string[] = [];
  let mainLogOffset = mainLogFile && fs.existsSync(mainLogFile) ? fs.statSync(mainLogFile).size : 0;

  // Chromium logs every response that is not a success as "Failed to load
  // resource", whose text has no URL, so the location of the message is added.
  // The text of a message is the preview of its arguments: the class name of
  // an object, such as `ErrorEvent`, or nothing at all. Such a message is
  // described from its arguments, read from the page after the event, and
  // `settle()` waits for that. A message of a worker names the worker.
  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() === "error") {
      const { url, lineNumber, columnNumber } = msg.location();
      const worker = msg.worker();
      const location = `${url ? ` (${url}:${lineNumber}:${columnNumber})` : ""}${worker ? ` (worker ${worker.url()})` : ""}`;
      const text = msg.text().replaceAll(ansiEscapePattern, "");

      if (url && badGatewayPattern.test(text)) {
        badGatewayErrors.push({ path: urlPath(url), text: `[renderer] ${text}${location}` });

        return;
      }

      const index = errorLogs.push(`[renderer] ${text}${location}`) - 1;

      if (!text.trim() || /^[A-Z]\w*$/.test(text)) {
        pendingDescriptions.push(
          describeConsoleArgs(msg).then((description) => {
            errorLogs[index] = `[renderer] ${description}${location}`;
          }),
        );
      }
    }
  };

  // Playwright gives an uncaught value that is not an `Error`, such as an
  // `Event`, an empty stack and its description as the message, so such an
  // error is described by its name and message, and its time ties it to the
  // main log.
  const onPageError = (error: Error) => {
    if (error.stack) {
      errorLogs.push(`[renderer] ${error.stack}`);

      return;
    }

    const description = [error.name, error.message].filter(Boolean).join(": ") || "<empty>";
    const text = `[renderer] uncaught ${description} without a stack, at ${new Date().toISOString()}`;

    if (error.message === "Event" && !error.name) {
      workerLoadErrors.push(text);
    } else {
      errorLogs.push(text);
    }
  };

  // A line of the main log starts with its level, in the file and on the
  // console alike, after the task prefix that turbo adds to the output of
  // `pnpm dev` when it streams it (`freelens:dev: `). Electron's IPC send
  // errors (`Error sending from <name>:`) have no level and count too ("Rules
  // That Fail Silently" in AGENTS.md).
  const readMainLog = () => {
    if (!mainLogFile || !fs.existsSync(mainLogFile)) {
      return;
    }

    const size = fs.statSync(mainLogFile).size;

    // A rotated log starts again from the beginning.
    if (size < mainLogOffset) {
      mainLogOffset = 0;
    }

    if (size === mainLogOffset) {
      return;
    }

    const fd = fs.openSync(mainLogFile, "r");

    try {
      const buffer = Buffer.alloc(size - mainLogOffset);

      fs.readSync(fd, buffer, 0, buffer.length, mainLogOffset);
      mainLogOffset = size;

      for (const line of buffer.toString("utf8").split("\n")) {
        const text = line.replaceAll(ansiEscapePattern, "");

        const devFileRouteFailure = devFileRouteFailurePattern.exec(text);

        if (devFileRouteFailure?.[1]) {
          devFileRouteFailures.push(urlPath(devFileRouteFailure[1]));
        }

        if (
          /^(?:[\w@/.-]+:[\w:-]+: )?\s*(?:error:|Error sending from \w+:)/.test(text) &&
          !abortedProxyRequestPattern.test(text.trim())
        ) {
          errorLogs.push(`[main] ${text.trim()}`);
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  };

  window.on("console", onConsole);
  window.on("pageerror", onPageError);

  return {
    ignore: (pattern: RegExp) => {
      ignored.push(pattern);
    },
    errors: () => {
      readMainLog();

      const failedPaths = new Set(devFileRouteFailures);
      const unexplainedBadGateways = badGatewayErrors
        .filter(({ path }) => !failedPaths.has(path))
        .map(({ text }) => text);

      return [...errorLogs, ...unexplainedBadGateways, ...(failedPaths.size ? [] : workerLoadErrors)].filter(
        (error) => !ignored.some((pattern) => pattern.test(error)),
      );
    },
    devFileRouteFailures: () => {
      readMainLog();

      return [...devFileRouteFailures];
    },
    settle: async () => {
      await Promise.all(pendingDescriptions);
    },
    stop: () => {
      window.off("console", onConsole);
      window.off("pageerror", onPageError);
    },
  };
}

/**
 * Connects to Freelens dev and collects the errors either process logs until
 * the session stops collecting or is closed. Closing a browser connected over
 * CDP closes only the connection; the app keeps running.
 */
export async function connectApp(): Promise<AppSession> {
  const browser = await chromium.connectOverCDP(cdpUrl);

  try {
    const window = await rootPage(browser);
    const collector = collectErrors(window);
    let collected: Promise<string[]> | undefined;

    const stopCollecting = () => {
      collected ??= (async () => {
        await collector.settle();

        const errors = collector.errors();

        collector.stop();

        return errors;
      })();

      return collected;
    };

    return {
      browser,
      window,
      errors: collector.errors,
      ignoreErrors: collector.ignore,
      devFileRouteFailures: collector.devFileRouteFailures,
      stopCollecting,
      close: async () => {
        const errors = await stopCollecting();

        await browser.close();

        return errors;
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/**
 * The page of the root frame: `https://renderer.freelens.app`, on the port of
 * the app's proxy. A cluster renders in an iframe of it, on
 * `<clusterId>.renderer.freelens.app`.
 */
async function rootPage(browser: Browser): Promise<Page> {
  const deadline = Date.now() + viewTimeout.timeout;

  while (Date.now() < deadline) {
    const page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((page) => URL.canParse(page.url()) && new URL(page.url()).hostname === "renderer.freelens.app");

    if (page) {
      await page.waitForFunction(() => globalThis.FreelensExtensionApi?.Renderer !== undefined, null, viewTimeout);

      return page;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`No Freelens window on ${cdpUrl}`);
}

/**
 * Navigates the root frame with `Renderer.Navigation.navigate` of the
 * extension API: the application menu belongs to the main process, which CDP
 * does not reach.
 */
async function navigate(window: Page, url: string) {
  console.log(`navigate to ${url}`);
  await window.evaluate((url) => {
    const renderer = globalThis.FreelensExtensionApi.Renderer;

    if (!renderer) {
      throw new Error("The page has no Renderer API");
    }

    renderer.Navigation.navigate(url);
  }, url);
}

/**
 * Dismisses the notifications, so that one still in its enter animation does
 * not intercept pointer events on the elements behind it.
 *
 * The selector matches only the close buttons inside the notifications area,
 * and any notification id: one created with an id of its own does not start
 * with `notification_`. The `CloseButton` component of Freelens is not one of
 * them; it closes the Extensions and Preferences pages (`SettingLayout`), and
 * clicking it there would leave the page.
 */
async function dismissNotifications(window: Page | Frame) {
  const notificationCloseSelector = '.Notifications [data-testid^="close-notification-for-"]';

  for (let attempt = 0; attempt < 10; attempt++) {
    const closeButtons = await window.$$(notificationCloseSelector);

    if (closeButtons.length === 0) break;

    for (const closeButton of closeButtons) {
      await closeButton.click({ force: true }).catch(() => {});
    }

    await window.waitForTimeout(200);
  }
}

/**
 * The installed extension on the Extensions page, which Freelens shows as a
 * card.
 */
interface InstalledEntry {
  /** The card of the extension, whether or not it is installed. */
  entry: Locator;
  /** Its status reads "Enabled"; "Incompatible" if the host refuses `engines.freelens`. */
  enabled: Locator;
  /** It is installed in place from this checkout. */
  inPlace: Locator;
  /** Opens the menu of the entry, with its Uninstall item. */
  openMenu: () => Promise<void>;
}

/**
 * Waits until the Extensions page has discovered the extensions, and returns
 * the entry of the extension.
 */
async function installedEntry(window: Page): Promise<InstalledEntry> {
  const cards = window.getByTestId("installed-extensions");
  const none = window.getByText("There are no extensions installed.", { exact: true });

  // Once the extensions are discovered, the page shows them, or a notice in
  // their place when no extension is installed, as in a fresh profile. The
  // card of the extension matches nothing until it is installed.
  await cards.or(none).first().waitFor(viewTimeout);

  // The title is the package name, or the name of the marketplace entry with
  // the package name in its `title` attribute.
  const title = window.getByTitle(extensionName, { exact: true }).or(window.getByText(extensionName, { exact: true }));
  const entry = cards.getByTestId("installed-extension-card").filter({ has: title });

  return {
    entry,
    enabled: entry.getByTestId("extension-status").getByText("Enabled", { exact: true }),
    // The source in the collapsed details names the directory, which is in the
    // DOM while the details are collapsed.
    inPlace: entry.getByTestId("extension-source").getByText(extensionDir, { exact: true }),
    openMenu: () => entry.getByTestId("icon-for-extension-card-menu").click(),
  };
}

/**
 * Uninstalls the extension from the Extensions page, from wherever it was
 * installed. An extension installed in place is forgotten, its directory
 * stays.
 */
async function uninstallExtension(window: Page, { entry, openMenu }: InstalledEntry) {
  console.log(`uninstall ${extensionName}`);
  await openMenu();
  await window.locator(".MenuActions .MenuItem").getByText("Uninstall", { exact: true }).click();
  await window.getByTestId("confirmation-dialog").getByTestId("confirm").click();
  await entry.waitFor({ state: "detached", ...viewTimeout });
}

/**
 * Installs this checkout in place from the Extensions page and waits until it
 * is enabled. An installation of the checkout that is already enabled is
 * kept, unless `reinstall` is set; any other installation of the extension,
 * such as the one from npm, is uninstalled first.
 */
export async function installExtension({ window }: AppSession, { reinstall = false } = {}) {
  await navigate(window, "/extensions");

  const installed = await installedEntry(window);

  if (await installed.entry.count()) {
    if (!reinstall && (await installed.inPlace.count()) && (await installed.enabled.count())) {
      console.log(`${extensionName} is installed from ${extensionDir}`);

      return;
    }

    await uninstallExtension(window, installed);
  }

  // A notification left by the uninstall or by a rebuild can cover the
  // Install button.
  await dismissNotifications(window);

  console.log(`install ${extensionDir}`);
  await window.getByPlaceholder("Name, URL, or path to a package or directory").fill(extensionDir);
  await window.getByRole("button", { name: "Install", exact: true }).click();

  // A directory is loaded in place only after a confirmation.
  await window.getByTestId("confirmation-dialog").getByTestId("confirm").click(viewTimeout);

  await installed.enabled.waitFor(viewTimeout);
  await dismissNotifications(window);
}

/**
 * The catalog id of the kind cluster, looked up by its name.
 */
async function kindClusterId(window: Page): Promise<string> {
  const id = await window.waitForFunction(
    (name) =>
      globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities
        .getItemsForApiKind("entity.k8slens.dev/v1alpha1", "KubernetesCluster")
        .find((entity) => entity.getName() === name)
        ?.getId(),
    `kind-${kindClusterName}`,
    viewTimeout,
  );

  return id.jsonValue() as Promise<string>;
}

/**
 * The phase of the kind cluster in the catalog: `connected`, `connecting`,
 * `disconnected`.
 */
async function kindClusterPhase(window: Page, id: string): Promise<string | undefined> {
  return window.evaluate(
    (id) => globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities.getById(id)?.status.phase,
    id,
  );
}

/**
 * Disconnects the kind cluster if it is connected, and waits until it is
 * disconnected. The app reads which versions of a CRD are served when it
 * connects, so a session that changes the CRDs starts and ends with a
 * disconnected cluster. Only the kind cluster is touched; the app may have
 * others.
 */
export async function disconnectKindCluster({ window }: AppSession) {
  const id = await kindClusterId(window);

  if ((await kindClusterPhase(window, id)) === "disconnected") {
    return;
  }

  console.log(`disconnect kind-${kindClusterName}`);
  await navigate(window, "/catalog");
  await window.evaluate(async (id) => {
    const entity = globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities.getById(id);

    if (!entity || !("disconnect" in entity) || typeof entity.disconnect !== "function") {
      throw new Error(`The catalog has no cluster ${id}`);
    }

    await entity.disconnect();
  }, id);
  await window.waitForFunction(
    (id) =>
      globalThis.FreelensExtensionApi.Renderer?.Catalog.catalogEntities.getById(id)?.status.phase === "disconnected",
    id,
    viewTimeout,
  );
}

/**
 * Connects the kind cluster, selects the namespace of the test objects, and
 * returns the cluster's frame, where the extension's pages, details and menus
 * render.
 *
 * When the frame does not render and the dev file route of Freelens dev has
 * failed a request since the cluster was opened, a module of the frame did not
 * load (see `devFileRouteFailurePattern`), and the frame is loaded once more.
 * A frame that does not render for any other reason fails on the timeout.
 */
export async function openKindCluster(session: AppSession): Promise<Frame> {
  const { window } = session;
  const id = await kindClusterId(window);
  const failuresBefore = session.devFileRouteFailures().length;

  await navigate(window, `/cluster/${id}`);

  const element = await window.waitForSelector(`#cluster-frame-${id}`, viewTimeout);
  const frame = await element.contentFrame();

  if (!frame) {
    throw new Error(`No iframe for kind-${kindClusterName}`);
  }

  const sidebarSelector = "[data-testid=cluster-sidebar]";

  try {
    await frame.waitForSelector(sidebarSelector, viewTimeout);
  } catch (error) {
    const failures = session.devFileRouteFailures().slice(failuresBefore);

    if (failures.length === 0) {
      throw error;
    }

    console.log(`reload the frame of kind-${kindClusterName}: the dev file route failed ${failures.join(", ")}`);
    await frame.goto(frame.url(), viewTimeout);
    await frame.waitForSelector(sidebarSelector, viewTimeout);
  }

  await selectTestNamespace(frame);

  return frame;
}

/**
 * Opens a page of the extension in the cluster frame, by its page id, the `id`
 * of its `clusterPages` registration. The sidebar entries of the kinds are
 * nested under the "Cert Manager" group, which the sidebar renders
 * collapsed, so the frame is navigated with `Renderer.Navigation.navigate` of
 * the extension API instead, as the fluxcd extension does.
 */
export async function openPage(frame: Frame, pageId: string) {
  const url = `/extension/${sanitizedExtensionId}/${pageId}`;

  console.log(`navigate the cluster frame to ${url}`);
  await frame.evaluate((url) => {
    const renderer = globalThis.FreelensExtensionApi.Renderer;

    if (!renderer) {
      throw new Error("The cluster frame has no Renderer API");
    }

    renderer.Navigation.navigate(url);
  }, url);
}

/**
 * Selects the namespace of the test objects in the namespace filter of a page
 * of the extension, which its `KubeObjectListLayout` renders for a namespaced
 * resource. The selection holds for every namespaced list of the cluster, and
 * the app keeps it, so it is made only when the filter shows another one. The
 * session opens no page of the host, whose requests can log errors of their
 * own: the Pods page asks for pod metrics, and kind has no metrics server.
 *
 * It waits for the sidebar entry of the extension first: the host enables the
 * routes of an extension together with its entries, and a navigation that comes
 * before them ends on the Overview.
 */
async function selectTestNamespace(frame: Frame) {
  await frame.waitForSelector(`[data-testid="sidebar-item-${sanitizedExtensionId}-cert-manager"]`, viewTimeout);
  await openPage(frame, namespacePageId);

  const label = frame.locator(".NamespaceSelect").getByText(`Namespace: ${testNamespace}`, { exact: true });
  const namespaceSelect = await frame.waitForSelector(".NamespaceSelect", viewTimeout);

  if (await label.count()) {
    return;
  }

  console.log(`select namespace ${testNamespace}`);
  await namespaceSelect.click();
  await namespaceSelect.type(testNamespace);
  await namespaceSelect.press("Enter");
  await namespaceSelect.click();
  await label.waitFor(viewTimeout);
}

/**
 * Runs kubectl against the kind cluster, never the current context, with the
 * input on stdin, and fails with its stderr when it exits non-zero.
 */
function runKubectl(args: string[], { input, quiet = false }: { input?: string; quiet?: boolean } = {}): string {
  const argv = ["--context", `kind-${kindClusterName}`, ...args];
  const command = `kubectl ${argv.join(" ")}`;

  if (!quiet) {
    console.log(command);
  }

  const { error, status, signal, stdout, stderr } = spawnSync("kubectl", argv, {
    encoding: "utf8",
    input,
    timeout: 5 * 60 * 1000,
  });

  if (error) {
    throw new Error(`${command} failed: ${error.message}`);
  }

  if (status !== 0) {
    throw new Error(`${command} exited with ${status ?? signal}: ${stderr.trim()}`);
  }

  if (!quiet && stdout.trim()) {
    console.log(stdout.trim());
  }

  return stdout;
}

function kubectl(...args: string[]): string {
  return runKubectl(args);
}

/** Whether a resource exists in the namespace of the test objects. */
export function resourceExists(resource: string, name: string): boolean {
  return (
    runKubectl(["get", resource, name, "-n", testNamespace, "--ignore-not-found", "-o", "name"], {
      quiet: true,
    }).trim() !== ""
  );
}

/**
 * Deletes the CRDs of the six kinds, and with them every object of theirs, the
 * cluster-scoped test object included.
 */
function deleteCertManagerCrds() {
  kubectl("delete", "crd", ...crdNames, "--ignore-not-found", "--wait");
}

/** The ValidatingAdmissionPolicy and binding of the cascade test (cluster-scoped, so not removed with the CRDs). */
const testPolicyName = "cert-manager-ext-test-deny-secret-delete";

function deleteTestPolicies() {
  kubectl("delete", "validatingadmissionpolicybinding", testPolicyName, "--ignore-not-found", "--wait");
  kubectl("delete", "validatingadmissionpolicy", testPolicyName, "--ignore-not-found", "--wait");
}

/**
 * Removes what an earlier run left, then applies the CRDs of the release and,
 * once they are established, the test objects.
 */
export function setUpCluster() {
  // Remove the policy first: it denies deleting the cascade-tls Secret, so the
  // namespace would otherwise stay Terminating and the wait would time out.
  deleteTestPolicies();
  kubectl("delete", "namespace", testNamespace, "--ignore-not-found", "--wait");
  deleteCertManagerCrds();

  // The CRDs of cert-manager, with the schema of its ACME solvers, are larger
  // than the annotation that a client-side apply writes, so they are applied
  // server-side. The apply prints their names, which `kubectl wait` takes.
  const crds = kubectl("apply", "--server-side", "--force-conflicts", "-o", "name", "-f", crdsUrl).trim().split("\n");

  kubectl("wait", "--for=condition=Established", ...crds, "--timeout=120s");
  kubectl("create", "namespace", testNamespace);
  applyFixture("cluster-objects.yaml");
  applyFixture("objects.yaml", "-n", testNamespace);

  // No controller runs, and the extension offers to delete an Order or a
  // Challenge only while it is stuck in a state that is not final.
  for (const resource of ["order", "challenge"]) {
    kubectl(
      "patch",
      resource,
      testObjectName,
      "-n",
      testNamespace,
      "--subresource=status",
      "--type=merge",
      "-p",
      '{"status":{"state":"pending"}}',
    );
  }

  // The search, sort and tile tests of issue #11 read the Certificates'
  // validity and readiness, which only the status carries. No controller runs,
  // so write them: test-expired is past, test-expiring is within 30 days, test
  // is far ahead, and test-ca is not Ready and has no notAfter (sorts last).
  const day = 86_400_000;
  const at = (days: number) => new Date(Date.now() + days * day).toISOString();
  const ready = (status: string) => [
    { type: "Ready", status, reason: "Test", message: "set by the integration test", lastTransitionTime: at(0) },
  ];
  const certStatuses: Record<string, object> = {
    test: { notAfter: at(365), conditions: ready("True") },
    "test-expired": { notAfter: at(-2), conditions: ready("True") },
    "test-expiring": { notAfter: at(10), conditions: ready("True") },
    "test-ca": { conditions: ready("False") },
  };
  for (const [name, status] of Object.entries(certStatuses)) {
    kubectl(
      "patch",
      "certificate",
      name,
      "-n",
      testNamespace,
      "--subresource=status",
      "--type=merge",
      "-p",
      JSON.stringify({ status }),
    );
  }
}

/**
 * Applies a fixture.
 */
function applyFixture(file: string, ...args: string[]) {
  const manifest = fs.readFileSync(path.join(fixturesDir, file), "utf8");

  runKubectl(["apply", ...args, "-f", "-"], { input: manifest });
}

/**
 * Deletes the test objects, with their namespace, and the CRDs.
 */
export function tearDownCluster() {
  try {
    // The policy goes first: it denies deleting the cascade-tls Secret, so the
    // namespace would otherwise stay Terminating and the wait would time out.
    deleteTestPolicies();
    kubectl("delete", "namespace", testNamespace, "--ignore-not-found", "--wait");
  } finally {
    deleteCertManagerCrds();
  }
}

/**
 * Waits until the object of the resource, in the namespace of the test objects,
 * has the condition with the status True, as a menu item of the extension wrote
 * it to the status.
 */
export async function waitForCondition(resource: string, name: string, type: string) {
  const args = [
    "get",
    resource,
    name,
    "-n",
    testNamespace,
    "-o",
    `jsonpath={.status.conditions[?(@.type=="${type}")].status}`,
  ];
  const deadline = Date.now() + viewTimeout.timeout;

  console.log(`wait for the condition ${type} of ${resource} ${name}`);

  while (Date.now() < deadline) {
    if (runKubectl(args, { quiet: true }).trim() === "True") {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error(`The ${resource} ${name} has no condition ${type} with the status True`);
}

/**
 * Patches a resource in the namespace of the test objects, its status
 * subresource when `status` is set, with a strategic merge.
 */
export function patchResource(resource: string, name: string, patch: object, { status = false } = {}) {
  const args = ["patch", resource, name, "-n", testNamespace];

  if (status) {
    args.push("--subresource=status");
  }

  args.push("--type=merge", "-p", JSON.stringify(patch));
  kubectl(...args);
}

/**
 * The `lastTransitionTime` of a condition, as the API stores it.
 */
export function conditionTransitionTime(resource: string, name: string, type: string): string {
  const path = `jsonpath={.status.conditions[?(@.type=="${type}")].lastTransitionTime}`;

  return kubectl("get", resource, name, "-n", testNamespace, "-o", path).trim();
}

/**
 * Creates a resource with the spec of an existing one, in the namespace of the
 * test objects, as cert-manager creates the next request or Order: no controller
 * runs, so a test does that part itself.
 */
export function createFrom(source: ResourceSource, metadata: { name: string; [field: string]: unknown }) {
  const manifest = JSON.stringify({ ...source, metadata });

  runKubectl(["create", "-n", testNamespace, "-f", "-"], { input: manifest });
}

export interface ResourceSource {
  apiVersion: string;
  kind: string;
  spec: unknown;
}

/** What `createFrom` takes from a resource, read before the resource is deleted. */
export function resourceSource(resource: string, name: string): ResourceSource {
  const { apiVersion, kind, spec } = JSON.parse(kubectl("get", resource, name, "-n", testNamespace, "-o", "json"));

  return { apiVersion, kind, spec };
}

/**
 * Waits until the value of an item of the open details drawer equals the
 * expected text, for a value that a watch updates in place.
 */
export async function waitForDetailsValue(frame: Frame, itemName: string, expected: string, scope?: Locator) {
  const value = scope ? drawerItemValue(frame, scope, itemName) : detailsItemValue(frame, itemName);
  const deadline = Date.now() + viewTimeout.timeout;

  while (Date.now() < deadline) {
    if ((await value.textContent()) === expected) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`The item ${itemName} of the details drawer did not become "${expected}"`);
}

/**
 * The uid of a resource in the namespace of the test objects.
 */
export function resourceUid(resource: string, name: string): string {
  return kubectl("get", resource, name, "-n", testNamespace, "-o", "jsonpath={.metadata.uid}").trim();
}

/**
 * The number of items in the host's store for the apiBase, read in the cluster
 * frame. -1 when the store does not exist yet, so a kind whose page has never
 * been opened reads 0 or -1.
 */
export async function storeItemCount(frame: Frame, apiBase: string): Promise<number> {
  return frame.evaluate((apiBase) => {
    const store = globalThis.FreelensExtensionApi?.Renderer?.K8sApi.apiManager.getStore(apiBase);

    return store ? store.items.length : -1;
  }, apiBase);
}

/**
 * Closes the details drawer if it is open: a click on a row toggles it.
 */
async function closeDetails(frame: Frame) {
  const details = frame.locator(".KubeObjectDetails");

  if (await details.isVisible()) {
    await frame.locator("body").press("Escape");
    await details.waitFor({ state: "hidden", ...viewTimeout });
  }
}

/**
 * The error view that the host's error boundary renders in place of a page or a
 * details panel of the extension that threw.
 */
function errorView(locator: Locator): Locator {
  return locator.locator(".ErrorBoundary");
}

/**
 * Throws when the host's error boundary rendered an error view inside the
 * locator.
 */
async function expectNoErrorView(locator: Locator, where: string) {
  const views = errorView(locator);
  const count = await views.count();

  if (count > 0) {
    const text = await views.first().innerText();

    throw new Error(`${where} shows the error view of the host: ${text.replaceAll("\n", " ")}`);
  }
}

/**
 * Opens a list page of the extension and returns the table row of a test
 * object, by default the one every kind has.
 */
export async function openListPage(frame: Frame, pageId: string, objectName = testObjectName): Promise<Locator> {
  await openPage(frame, pageId);
  await closeDetails(frame);

  const row = frame
    .locator(".TableRow")
    .filter({ has: frame.locator(".TableCell").getByText(objectName, { exact: true }) });

  // A page that crashed never shows the row, so the error view ends the wait too.
  await row
    .or(errorView(frame.locator("main")))
    .first()
    .waitFor(viewTimeout);
  await expectNoErrorView(frame.locator("main"), "The list page");

  return row;
}

/**
 * The names in the rows of the list, in their current order (the first cell
 * after the checkbox is the name).
 */
export async function listRowNames(frame: Frame): Promise<string[]> {
  await frame.locator(".TableRow").first().waitFor(viewTimeout);

  return frame
    .locator(".TableRow")
    .evaluateAll((rows) =>
      rows.map((row) => row.querySelector(".TableCell:not(.checkbox)")?.textContent?.trim() ?? ""),
    );
}

/**
 * Waits until the list's row names equal the expected ones, in order. The list
 * re-renders asynchronously after a sort, a tile filter or a search, so the
 * names are polled rather than read once.
 */
export async function waitForRowNames(frame: Frame, expected: string[]) {
  const deadline = Date.now() + viewTimeout.timeout;
  let names: string[] = [];

  while (Date.now() < deadline) {
    names = await listRowNames(frame);
    if (names.length === expected.length && names.every((name, i) => name === expected[i])) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  throw new Error(`The list rows are [${names.join(", ")}], not [${expected.join(", ")}]`);
}

/**
 * Waits until the given names appear in the list in this order. Rows of other
 * objects, such as the fixtures of other tests, may sit anywhere around them.
 */
export async function waitForRowOrder(frame: Frame, expected: string[]) {
  const deadline = Date.now() + viewTimeout.timeout;
  let names: string[] = [];

  while (Date.now() < deadline) {
    names = (await listRowNames(frame)).filter((name) => expected.includes(name));
    if (names.length === expected.length && names.every((name, i) => name === expected[i])) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  throw new Error(`The rows [${expected.join(", ")}] are listed as [${names.join(", ")}]`);
}

/**
 * Sorts the list ascending by the column with the given header title, whatever
 * the order was before: Freelens keeps the order of a list in the profile, and
 * a click on a column that is already sorted ascending would sort it descending.
 */
export async function sortAscendingBy(frame: Frame, title: string) {
  const header = frame.locator(".TableHead .TableCell").filter({ hasText: title }).first();
  const ascending = header.locator(".sortIcon.enabled").filter({ hasText: "arrow_drop_up" });

  if ((await ascending.count()) === 0) {
    await header.click();
  }

  await ascending.waitFor(viewTimeout);
}

/**
 * Clicks a tile of the Certificates health summary, by its CertTile id.
 */
export async function clickCertTile(frame: Frame, tile: string) {
  await frame.getByTestId(`cert-health-tile-${tile}`).click();
}

/**
 * The computed border color and top padding of a tile of the Certificates
 * health summary, which the stylesheet of the extension sets on the host's card.
 */
export async function certTileStyle(frame: Frame, tile: string): Promise<{ borderColor: string; paddingTop: string }> {
  return frame.getByTestId(`cert-health-tile-${tile}`).evaluate((element) => {
    const { borderTopColor, paddingTop } = getComputedStyle(element);

    return { borderColor: borderTopColor, paddingTop };
  });
}

/**
 * Types into the list's search box (an empty string clears it).
 */
export async function searchList(frame: Frame, text: string) {
  await frame.locator(".SearchInput input").fill(text);
}

/**
 * The drawer of the details, which the host renders in the cluster frame.
 */
export function detailsDrawer(frame: Frame): Locator {
  return frame.locator(".KubeObjectDetails");
}

/**
 * Waits for an item of the open details drawer, after checking that the host's
 * error boundary rendered no error view in it.
 */
export async function waitForDetailsItem(frame: Frame, itemName: string) {
  const details = detailsDrawer(frame);

  // A panel that crashed never shows the item, so the error view ends the wait too.
  await details
    .locator(".DrawerItem .name")
    .getByText(itemName, { exact: true })
    .or(errorView(details))
    .first()
    .waitFor(viewTimeout);
  await expectNoErrorView(details, "The details drawer");
}

/**
 * The value of an item of the open details drawer.
 */
export function detailsItemValue(frame: Frame, itemName: string): Locator {
  return drawerItemValue(frame, detailsDrawer(frame), itemName);
}

/**
 * The value of a drawer item inside the element, for an item whose name the
 * drawer has elsewhere too: the certificates of a Secret have their own
 * "Common Name", "DNS Names", "Issuer" and "Not Before" rows.
 */
export function drawerItemValue(frame: Frame, scope: Locator, itemName: string): Locator {
  return scope
    .locator(".DrawerItem")
    .filter({ has: frame.locator(".name").getByText(itemName, { exact: true }) })
    .locator(".value");
}

/**
 * The names of the items that the host shows for the custom resource in the
 * open details drawer, apart from those of the extension's panel: the printer
 * columns of the CRD, and the conditions.
 */
export async function hostDetailsItemNames(frame: Frame): Promise<string[]> {
  const hostDetails = detailsDrawer(frame).locator(".CustomResourceDetails");

  await hostDetails.waitFor({ state: "attached", ...viewTimeout });

  return hostDetails.locator(".DrawerItem > .name").allTextContents();
}

/**
 * The section of the open details drawer that `Renderer.Component.SecretCertificates`
 * renders, with the certificates of a Secret.
 */
export function secretCertificatesSection(frame: Frame): Locator {
  return detailsDrawer(frame).locator(".SecretCertificates");
}

/**
 * The block of one certificate in the section of `SecretCertificates`, by its
 * title: the key of the Secret, or `key (n/m)` for a certificate of a chain.
 */
export function secretCertificate(frame: Frame, title: string): Locator {
  return secretCertificatesSection(frame)
    .locator(".certificate")
    .filter({ has: frame.locator(".certificate-title").getByText(title, { exact: true }) });
}

/**
 * Opens the details of the row's object and waits for an item of the
 * extension's details panel.
 */
export async function openDetails(frame: Frame, row: Locator, itemName: string) {
  // The name is the first cell after the checkbox; a reference in another
  // column can have the same name.
  await row.locator(".TableCell:not(.checkbox)").first().getByText(testObjectName, { exact: true }).click();
  await waitForDetailsItem(frame, itemName);
}

/**
 * The API link of the object in the open details drawer: the host keeps it in
 * the `kube-details` parameter of the cluster frame's URL, in the version of
 * the store that the page took the object from.
 */
export async function detailsObjectLink(frame: Frame): Promise<string> {
  const search = await frame.evaluate(() => window.location.search);

  return new URLSearchParams(search).get("kube-details") ?? "";
}

/**
 * Throws unless the open details drawer shows its object in the API version.
 */
export async function expectDetailsApiVersion(frame: Frame, apiVersion: string) {
  const apiLink = await detailsObjectLink(frame);

  if (!apiLink.startsWith(`/apis/${apiVersion}/`)) {
    throw new Error(`The details drawer shows ${apiLink || "no object"}, not an object of ${apiVersion}`);
  }
}

/**
 * Opens the context menu of the row and returns the menu, which the host
 * renders outside the row.
 */
export async function openRowMenu(frame: Frame, row: Locator): Promise<Locator> {
  const trigger = row.locator('.TableCell.menu [data-testid^="icon-for-menu-actions-for-kube-object-menu-for-"]');
  const triggerTestId = await trigger.getAttribute("data-testid", viewTimeout);

  if (!triggerTestId) {
    throw new Error("The row has no menu");
  }

  await trigger.click();

  const menu = frame.getByTestId(triggerTestId.replace(/^icon-for-/, ""));

  await menu.waitFor(viewTimeout);

  return menu;
}

/**
 * The title of the item of the menu. It has to be a `.title` element: in the
 * toolbar of the details drawer the host hides only that, and any other text
 * of the item stays on top of the next icon.
 */
function menuItem(menu: Locator, title: string): Locator {
  return menu.locator(".MenuItem .title").getByText(title, { exact: true });
}

/**
 * Waits for the item of the menu with the title.
 */
export async function waitForMenuItem(menu: Locator, title: string) {
  await menuItem(menu, title).first().waitFor(viewTimeout);
}

/**
 * Clicks the item of the menu with the title, then dismisses the notification
 * the item shows, so that it does not cover the next view.
 */
export async function clickMenuItem(frame: Frame, menu: Locator, title: string) {
  await menuItem(menu, title).first().click();
  await dismissNotifications(frame);
}

/**
 * Throws unless the toolbar of the open details drawer has the item with the
 * title and shows its icon alone.
 */
export async function expectToolbarIconOnly(frame: Frame, title: string) {
  const toolbar = detailsDrawer(frame).locator(".MenuActions.toolbar");
  const label = menuItem(toolbar, title);

  await label.first().waitFor({ state: "attached", ...viewTimeout });

  if (await label.first().isVisible()) {
    throw new Error(`The toolbar of the details drawer shows the label of ${title}`);
  }

  await toolbar
    .locator(".MenuItem")
    .filter({ has: frame.locator(".title").getByText(title, { exact: true }) })
    .locator(".Icon")
    .first()
    .waitFor({ state: "visible", ...viewTimeout });
}

/**
 * Accepts the confirmation dialog that a menu item opened, after checking the
 * label of its OK button, and waits for the dialog to close.
 */
export async function confirmDialog(frame: Frame, labelOk: string) {
  const dialog = frame.getByTestId("confirmation-dialog");
  const ok = dialog.getByTestId("confirm");

  await ok.getByText(labelOk, { exact: true }).waitFor(viewTimeout);
  await ok.click();
  await dialog.waitFor({ state: "hidden", ...viewTimeout });
}
