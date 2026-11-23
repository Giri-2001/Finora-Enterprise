import { createHash } from "node:crypto";
import { join, resolve, sep } from "node:path";

/** Exact server-verified principal; never derive from USB directory name. */
export interface FinoraOwnerAuthorityScope {
  userId: string;
  ownerId: string;
  businessId: string;
  branchId: string;
}

function requireIdentity(value: string, name: string): string {
  if (typeof value !== "string" ||
      value.length < 1 || value.length > 256 ||
      value.trim() !== value ||
      /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error(`Invalid verified authority ${name}.`);
  }
  return value;
}

/**
 * Provides a deterministic *directory only*, not authentication or a grant.
 * No filesystem access, no device enrollment, no legacy Control Store mutation.
 * Caller MUST validate all four IDs against a verified server principal.
 */
export function resolveFinoraOwnerAuthorityDirectory(
  userDataRoot: string,
  verified: FinoraOwnerAuthorityScope,
): string {
  if (typeof userDataRoot !== "string" || userDataRoot.length === 0) {
    throw new Error("Authority root is unavailable.");
  }
  const tuple = [
    requireIdentity(verified.userId, "userId"),
    requireIdentity(verified.ownerId, "ownerId"),
    requireIdentity(verified.businessId, "businessId"),
    requireIdentity(verified.branchId, "branchId"),
  ];
  const digest = createHash("sha256")
    .update(JSON.stringify(["PAISARULE_OWNER_SCOPE_V1", ...tuple]), "utf8")
    .digest("hex");
  const base = resolve(userDataRoot, "FINORA", "owner-authorities", "v1");
  const destination = resolve(join(base, digest));
  if (!destination.startsWith(base + sep)) {
    throw new Error("Authority scope escaped its storage root.");
  }
  return destination;
}