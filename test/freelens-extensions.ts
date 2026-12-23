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

interface CardProps {
  onClick?: () => void;
  "aria-label"?: string;
  className?: string;
  "data-testid"?: string;
  children?: React.ReactNode;
}

/** Takes the props of the host's `Card` and no other, and is a button when it has an `onClick`, as there. */
function Card({ onClick, "aria-label": ariaLabel, className, "data-testid": testId, children }: CardProps) {
  const props = { className: `Card ${className ?? ""}`, "aria-label": ariaLabel, "data-testid": testId };

  return onClick
    ? React.createElement("button", { type: "button", ...props, onClick }, children)
    : React.createElement("section", props, children);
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
  return React.createElement(
    "div",
    { className: "DrawerItem" },
    React.createElement("span", { className: "name" }, name),
    React.createElement("span", { className: "value" }, children),
  );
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

interface LocaleDateProps {
  date: string;
}

function LocaleDate({ date }: LocaleDateProps) {
  return React.createElement("span", null, date);
}

/**
 * What a request rejects with when it is answered with a status outside 2xx,
 * unless it is a GET answered 403: `JsonApiErrorParsed` of
 * `packages/utility-features/json-api/src/json-api.ts` in freelensapp/freelens
 * at v2.2.0. It is not part of the extension API; `getStatusCode` below tests
 * for the class, and tests construct it.
 */
export class JsonApiErrorParsed {
  isUsedForNotification = false;

  constructor(
    private error: { code?: number; message?: string } | string | DOMException,
    private messages: string[],
    private readonly responseStatus?: number,
  ) {}

  get isAborted() {
    return (this.error as { code?: number }).code === DOMException.ABORT_ERR;
  }

  get status(): number | undefined {
    return this.responseStatus;
  }

  get code(): number | undefined {
    const code = isObject(this.error) ? (this.error as { code?: number }).code : undefined;

    return typeof code === "number" ? code : this.status;
  }

  toString() {
    return this.messages.join("\n");
  }
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function isKubeStatus(value: object): value is { kind: "Status"; code: number } {
  return "kind" in value && value.kind === "Status" && "code" in value && typeof value.code === "number";
}

/**
 * The logic of `getStatusCode` of the host at v2.2.0, in the same file as
 * `JsonApiErrorParsed`, and not a simplified one: a test of a failed request
 * must see the code, or its absence, that Freelens gives for the same value.
 */
function getStatusCode(error: unknown): number | undefined {
  const seen = new Set<object>();
  let current = error;

  while (isObject(current) && !seen.has(current)) {
    seen.add(current);

    if (current instanceof JsonApiErrorParsed) {
      return current.isAborted ? undefined : current.code;
    }

    if (isKubeStatus(current)) {
      return current.code;
    }

    if (!(current instanceof Error)) {
      return undefined;
    }

    current = current.cause;
  }

  return undefined;
}

interface ColumnsForOptions {
  columns: Record<string, unknown>;
}

/** The registration that `columnsFor` of the host builds for a model with a `crd`. */
function columnsFor(model: { kind: string; crd: { apiVersions: string[] } }, { columns }: ColumnsForOptions) {
  return { kind: model.kind, apiVersions: model.crd.apiVersions, columns };
}

/** Captures the body posted to SelfSubjectAccessReview; tests set its result. */
export const kubeJsonApiPost = vi.fn();

export const Renderer = {
  Component: {
    Card,
    // Captures the parameters; a test renders their message.
    ConfirmDialog: { open: vi.fn() },
    Dialog,
    DrawerItem,
    DrawerTitle,
    Icon,
    LocaleDate,
    MenuItem,
    MonacoEditor,
    KubeObjectListLayout,
    Notifications: { error: vi.fn() },
    SecretCertificates,
  },
  Catalog: {
    getActiveCluster: () => ({ id: "test-cluster" }),
  },
  Navigation: {
    showDetails: vi.fn(),
  },
  K8sApi: {
    KubeObject: LensExtensionKubeObject,
    LensExtensionKubeObject,
    KubeApi: class KubeApi {},
    KubeObjectStore: class KubeObjectStore {},
    columnsFor,
    getStatusCode,
    // A test that reads the Ingresses replaces the getter with a store of its own.
    get ingressStore(): unknown {
      throw new Error("The test sets no ingressStore");
    },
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
  Store: {
    ExtensionStore,
  },
};
