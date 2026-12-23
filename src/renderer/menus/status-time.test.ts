import { describe, expect, it } from "vitest";
import { conditionTime } from "./status-time";

describe("conditionTime", () => {
  it("leaves out the fraction of a second, which cert-manager would drop", () => {
    expect(conditionTime(new Date("2026-06-01T10:20:30.987Z"))).toBe("2026-06-01T10:20:30Z");
    expect(conditionTime(new Date("2026-06-01T10:20:30.000Z"))).toBe("2026-06-01T10:20:30Z");
  });

  it("defaults to now", () => {
    expect(conditionTime()).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });
});
