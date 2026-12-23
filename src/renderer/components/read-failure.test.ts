/**
 * Author: Maifee Ul Asad <maifeeulasad@gmail.com>
 * Co-Author: Claude Opus 5.6 <noreply@anthropic.com>
 */

import { describe, expect, it } from "vitest";
import { JsonApiErrorParsed } from "../../../test/freelens-extensions";
import { aborted, failedWith, forbidden, noAnswer } from "../../../test/request-errors";
import { loadFailureText, readFailureText } from "./read-failure";

function loadError(cause: unknown): Error {
  return new Error("Failed to load /apis/acme.cert-manager.io/v1/orders", { cause });
}

describe("readFailureText", () => {
  it("names a missing permission for a 403, whatever its message says", () => {
    expect(readFailureText(forbidden('secrets "web-tls" is forbidden'))).toBe("cannot read (no permission)");
    expect(readFailureText(failedWith(403, "denied"))).toBe("cannot read (no permission)");
    expect(readFailureText(loadError(forbidden()))).toBe("cannot read (no permission)");
  });

  it("gives the message of the request for any other status", () => {
    expect(readFailureText(failedWith(404, "not found"))).toBe("cannot read: not found");
    expect(readFailureText(failedWith(500, "etcd timed out"))).toBe("cannot read: etcd timed out");
  });

  it("gives the message of the cause, not the one of the store's error", () => {
    expect(readFailureText(loadError(failedWith(500, "etcd timed out")))).toBe("cannot read: etcd timed out");
    expect(readFailureText(loadError(noAnswer()))).toBe("cannot read: Failed to fetch");
  });

  it("gives the message of an error without a status code", () => {
    expect(readFailureText(noAnswer())).toBe("cannot read: Failed to fetch");
    expect(readFailureText(aborted())).toBe("cannot read: The operation was aborted.");
    // A GET answered 403 by a proxy, whose body is not a Status.
    expect(readFailureText("Access denied by proxy")).toBe("cannot read: Access denied by proxy");
  });

  it("falls back to the outer message when the cause has none", () => {
    expect(readFailureText(loadError({}))).toBe("cannot read: Failed to load /apis/acme.cert-manager.io/v1/orders");
    expect(readFailureText(loadError(new JsonApiErrorParsed({}, [""], 502)))).toBe(
      "cannot read: Failed to load /apis/acme.cert-manager.io/v1/orders",
    );
  });

  it("never shows [object Object] or an empty reason", () => {
    for (const error of [undefined, null, {}, "", Object.create(null), new Error("")]) {
      expect(readFailureText(error)).toBe("cannot read");
    }
  });

  it("ends on a cause that points back to its error", () => {
    const error = new Error("outer");
    error.cause = new Error("inner", { cause: error });
    expect(readFailureText(error)).toBe("cannot read: inner");
  });

  it("shows the start of a long body on one line", () => {
    const text = readFailureText(failedWith(502, `<html>\n  <body>${"x".repeat(500)}</body>\n</html>`));
    expect(text).toMatch(/^cannot read: <html> <body>x+…$/);
    expect(text.length).toBeLessThan(220);
  });
});

describe("loadFailureText", () => {
  it("is undefined for a store without load errors, and the reason of the first one otherwise", () => {
    expect(loadFailureText({ loadErrors: [] })).toBeUndefined();
    expect(loadFailureText({ loadErrors: [loadError(forbidden())] })).toBe("cannot read (no permission)");
  });
});
