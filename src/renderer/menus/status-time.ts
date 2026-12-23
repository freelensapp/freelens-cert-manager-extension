/**
 * The time for the `lastTransitionTime` of a condition, in whole seconds, as
 * Kubernetes writes its times.
 *
 * cert-manager reads a time with a fraction and writes it back without one. Its
 * webhook then takes the `Approved` or `Denied` condition of a
 * CertificateRequest for modified and refuses every later update of the status,
 * so the request never gets its certificate.
 */
export function conditionTime(date: Date = new Date()): string {
  return date.toISOString().replace(/\.\d+Z$/, "Z");
}
