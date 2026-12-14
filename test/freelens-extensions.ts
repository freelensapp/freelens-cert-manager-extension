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

interface MonacoEditorProps {
  value?: string;
  onChange?: (value: string) => void;
}

function MonacoEditor({ value, onChange }: MonacoEditorProps) {
  return React.createElement("textarea", {
    className: "MonacoEditor",
    value: value ?? "",
    onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => onChange?.(e.target.value),
  });
}

interface MenuItemProps {
  onClick?: () => void;
  children?: React.ReactNode;
}

function MenuItem({ onClick, children }: MenuItemProps) {
  return React.createElement("button", { type: "button", className: "MenuItem", onClick }, children);
}

interface IconProps {
  title?: string;
}

function Icon({ title }: IconProps) {
  return React.createElement("span", { className: "Icon" }, title);
}

interface SecretCertificatesProps {
  data: Partial<Record<string, string>>;
}

/** Renders the `key=value` pairs of the data it gets, so a test sees what the component passed. */
function SecretCertificates({ data }: SecretCertificatesProps) {
  return React.createElement(
    "div",
    { className: "SecretCertificates" },
    Object.entries(data).map(([key, value]) => React.createElement("div", { key, "data-key": key }, `${key}=${value}`)),
  );
}

/** Captures the body posted to SelfSubjectAccessReview; tests set its result. */
export const kubeJsonApiPost = vi.fn();

export const Renderer = {
  Component: {
    Dialog,
    DrawerItem,
    DrawerTitle,
    Icon,
    MenuItem,
    MonacoEditor,
    KubeObjectListLayout,
    SecretCertificates,
  },
  Catalog: {
    getActiveCluster: () => ({ id: "test-cluster" }),
  },
  K8sApi: {
    KubeObject: LensExtensionKubeObject,
    LensExtensionKubeObject,
    KubeApi: class KubeApi {},
    KubeObjectStore: class KubeObjectStore {},
    // Read by name in CertificateSecret; tests set its resolved value per case.
    secretsApi: {
      get: vi.fn(),
    },
    KubeJsonApi: {
      forCluster: () => ({ post: kubeJsonApiPost }),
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
