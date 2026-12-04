/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Sonnet 4.6 <noreply@anthropic.com>
 *
 * Source: https://github.com/freelensapp/freelens-example-extension/blob/main/test/freelens-extensions.ts
 *
 * Minimal stub of `@freelensapp/extensions` for unit tests.
 * The real package reads globalThis.FreelensExtensionApi set by the host;
 * vitest.config.ts aliases the import to this stub instead.
 * Only the surface exercised by tests is stubbed here.
 */

import React from "react";
import { vi } from "vitest";

class LensExtensionKubeObject {
  apiVersion?: string;
  kind?: string;
  metadata?: { name?: string; namespace?: string };
  spec?: unknown;
  status?: unknown;

  constructor(data: Record<string, unknown> = {}) {
    Object.assign(this, data);
  }

  getName() {
    return this.metadata?.name ?? "";
  }

  getNs() {
    return this.metadata?.namespace || undefined;
  }

  static getStore(): never {
    throw new Error(`Store for ${LensExtensionKubeObject.name} is not registered.`);
  }
}

class ExtensionStore<_M extends object> {}

interface KubeObjectListLayoutProps {
  store: { items: unknown[] };
  renderTableContents: (item: unknown) => React.ReactNode[];
}

function KubeObjectListLayout({ store, renderTableContents }: KubeObjectListLayoutProps) {
  return React.createElement(
    "div",
    null,
    store.items.map((item, index) => React.createElement("div", { key: index }, ...renderTableContents(item))),
  );
}

interface DialogProps {
  isOpen: boolean;
  children?: React.ReactNode;
}

function Dialog({ isOpen, children }: DialogProps) {
  return isOpen ? React.createElement("div", null, children) : null;
}

interface DrawerTitleProps {
  children?: React.ReactNode;
}

function DrawerTitle({ children }: DrawerTitleProps) {
  return React.createElement("div", { className: "DrawerTitle" }, children);
}

interface DrawerItemProps {
  name?: React.ReactNode;
  children?: React.ReactNode;
}

function DrawerItem({ name, children }: DrawerItemProps) {
  return React.createElement("div", { className: "DrawerItem" }, name, children);
}

export const Renderer = {
  Component: {
    Dialog,
    DrawerItem,
    DrawerTitle,
    KubeObjectListLayout,
  },
  K8sApi: {
    KubeObject: LensExtensionKubeObject,
    LensExtensionKubeObject,
    KubeApi: class KubeApi {},
    KubeObjectStore: class KubeObjectStore {},
    // Read by name in X509Details; tests set its resolved value per case.
    secretsApi: {
      get: vi.fn(),
    },
  },
};

export const Common = {
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  Store: {
    ExtensionStore,
  },
};
