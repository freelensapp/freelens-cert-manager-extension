/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 *
 * What a request to Kubernetes rejects with in Freelens 2.2, one value per
 * shape of "What a failed request rejects with" in
 * `docs/extensions/migrating-from-v1.md` of freelensapp/freelens.
 */

import { JsonApiErrorParsed } from "./freelens-extensions";

/** A GET answered 403: the plain `Status` object of the body. */
export function forbidden(message = "is forbidden"): object {
  return { kind: "Status", apiVersion: "v1", status: "Failure", message, reason: "Forbidden", code: 403 };
}

/** Any other answer outside 2xx: no `message`, the text is in `toString()`. */
export function failedWith(code: number, message: string): object {
  return new JsonApiErrorParsed({ code, message }, [message], code);
}

/** A request without an answer, which has no status code. */
export function noAnswer(): Error {
  return new TypeError("Failed to fetch");
}

export function aborted(): Error {
  return new DOMException("The operation was aborted.", "AbortError");
}
