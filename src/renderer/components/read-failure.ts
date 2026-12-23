/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 *
 * The text a view shows in place of what it could not read, so that a refused
 * or failed read is not taken for an object that is not there.
 *
 * A failed request does not reject with one type: a GET answered 403 rejects
 * with the plain `Status` object, any other failure with an object that has no
 * `message` but a `toString()`, and a request without an answer with an
 * `Error`. A store wraps each of them as the `cause` of an `Error` whose own
 * message, "Failed to load ...", does not say why.
 */

import { Renderer } from "@freelensapp/extensions";

/** The longest reason shown: the body of a failed request can be the whole error page of a proxy. */
const MAX_MESSAGE_LENGTH = 200;

function ownMessage(error: unknown): string | undefined {
  let message: unknown;

  if (typeof error === "string") {
    message = error;
  } else if (typeof error === "object" && error !== null) {
    message = "message" in error ? error.message : undefined;

    // Without a prototype an object has no `toString()`, and `String()` throws.
    if (typeof message !== "string" && typeof error.toString === "function") {
      const text = String(error);

      message = text === "[object Object]" ? undefined : text;
    }
  }

  if (typeof message !== "string") return undefined;

  const line = message.replace(/\s+/g, " ").trim();

  if (!line) return undefined;

  return line.length > MAX_MESSAGE_LENGTH ? `${line.slice(0, MAX_MESSAGE_LENGTH)}…` : line;
}

/** The message of the innermost cause that has one. */
function causeMessage(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let message: string | undefined;
  let current = error;

  while (current !== undefined && current !== null && !seen.has(current)) {
    seen.add(current);
    message = ownMessage(current) ?? message;
    current = current instanceof Error ? current.cause : undefined;
  }

  return message;
}

/** Why a read failed, from what the request rejected with or a load error of a store. */
export function readFailureText(error: unknown): string {
  if (Renderer.K8sApi.getStatusCode(error) === 403) return "cannot read (no permission)";

  const message = causeMessage(error);

  return message ? `cannot read: ${message}` : "cannot read";
}

/**
 * Why the last load of a store failed, or undefined when it did not. Call it
 * while an `observer` renders: `loadErrors` is observable.
 *
 * The errors are of the store, not of the caller: a load of several namespaces
 * by a list page leaves those of the other namespaces here too, and an error
 * does not say which namespace it is of. So look in the store first, and use
 * this only for what is not there.
 */
export function loadFailureText(store: { readonly loadErrors: readonly Error[] }): string | undefined {
  const [error] = store.loadErrors;

  return error && readFailureText(error);
}
