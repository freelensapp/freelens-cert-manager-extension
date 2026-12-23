import { describe, expect, it } from "vitest";
import printerColumns from "../../test/printer-columns.json";
import { customResourceColumns } from "./custom-resource-columns";

// The names of the printer columns by release of cert-manager, then by kind and
// version, extracted from the CRDs ("CRD KubeObject Pattern" in AGENTS.md).
const releases: Record<string, Record<string, string[]>> = printerColumns;

/** The columns of a kind and version in any of the releases. */
function columnsInAnyRelease(resource: string): string[] {
  return [...new Set(Object.values(releases).flatMap((resources) => resources[resource] ?? []))];
}

// The registered columns, keyed as in the fixture.
const registered = customResourceColumns.flatMap(({ kind, apiVersions, columns }) =>
  apiVersions.map((apiVersion): [string, string[]] => [`${kind} ${apiVersion}`, Object.keys(columns)]),
);

describe("customResourceColumns", () => {
  // The host ignores a name that the CRD does not have, so a typo would leave the column in place.
  it.each(registered)("names only printer columns of %s", (resource, columns) => {
    const known = columnsInAnyRelease(resource);

    expect(columns.filter((column) => !known.includes(column))).toEqual([]);
  });

  // The host never shows `Age` in the details. A column that a new release adds
  // shows up here, to be hidden if the panel of the kind shows it.
  it("leaves to the host only the columns that no panel shows", () => {
    const columnsOf = new Map(registered);
    const shown = Object.fromEntries(
      [...new Set(Object.values(releases).flatMap(Object.keys))].map((resource) => [
        resource,
        columnsInAnyRelease(resource).filter(
          (column) => column !== "Age" && !columnsOf.get(resource)?.includes(column),
        ),
      ]),
    );

    expect(shown).toEqual({
      "Certificate cert-manager.io/v1": [],
      "CertificateRequest cert-manager.io/v1": ["Approved", "Denied", "Ready", "Requester"],
      "Issuer cert-manager.io/v1": ["Ready"],
      "ClusterIssuer cert-manager.io/v1": ["Ready"],
      "Order acme.cert-manager.io/v1": [],
      "Challenge acme.cert-manager.io/v1": [],
    });
  });
});
