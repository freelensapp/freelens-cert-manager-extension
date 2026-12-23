/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 *
 * A store for the tests of the views that load one. `loadAll` follows
 * `KubeObjectStore` of Freelens v2.2.0
 * (`packages/core/src/common/k8s-api/kube-object.store.ts`) in what a view can
 * see of a failed load: it never rejects, it keeps the errors in `loadErrors`,
 * and without `onLoadFailure` a failed list resets the store.
 */

import { observable, runInAction } from "mobx";
import { vi } from "vitest";

interface LoadAllParams {
  namespaces: string[];
  reqInit?: { signal?: AbortSignal };
  onLoadFailure?: (error: unknown) => void;
}

export interface FakeObject {
  metadata: { uid?: string; name: string; namespace?: string; [key: string]: unknown };
  spec?: unknown;
  status?: unknown;
}

/** An object as the host hands it over: the methods of `KubeObject` over the raw data. */
export function kubeObject(raw: FakeObject) {
  return {
    ...raw,
    getId: () => raw.metadata.uid ?? raw.metadata.name,
    getName: () => raw.metadata.name,
    getNs: () => raw.metadata.namespace,
  };
}

type Item = ReturnType<typeof kubeObject>;

export class FakeStore {
  readonly items = observable.array<Item>([], { deep: false });
  readonly errors = observable.array<Error>([], { deep: false });
  /** The answer of the API server for one namespace; empty by default. */
  readonly list = vi.fn((_namespace: string, _signal?: AbortSignal): Promise<Item[]> => Promise.resolve([]));
  readonly subscribe = vi.fn((_params: LoadAllParams) => () => {});
  private currentLoad: object | undefined;

  get loadErrors(): readonly Error[] {
    return this.errors.slice();
  }

  getAllByNs(namespace: string): Item[] {
    return this.items.filter((item) => item.getNs() === namespace);
  }

  readonly loadAll = vi.fn(async ({ namespaces, reqInit, onLoadFailure }: LoadAllParams) => {
    const load = {};
    const addError = (error: Error) => {
      if (this.currentLoad === load && !reqInit?.signal?.aborted) runInAction(() => this.errors.push(error));
    };

    this.currentLoad = load;
    runInAction(() => this.errors.clear());

    const results = await Promise.allSettled(namespaces.map((ns) => this.list(ns, reqInit?.signal)));

    if (reqInit?.signal?.aborted) return undefined;

    const loaded: Item[] = [];

    for (const result of results) {
      if (result.status === "fulfilled") {
        loaded.push(...result.value);
        continue;
      }

      const error = new Error("Failed to load /apis/test", { cause: result.reason });

      addError(error);

      if (!onLoadFailure) {
        runInAction(() => this.items.clear());

        return undefined;
      }

      onLoadFailure(error);
    }

    runInAction(() =>
      this.items.replace([...this.items.filter((item) => !namespaces.includes(item.getNs() ?? "")), ...loaded]),
    );

    return loaded;
  });
}
