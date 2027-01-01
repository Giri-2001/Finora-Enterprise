import {
  formatSubscriberTime
} from "../../control-center/paisaruleSubscriberTime.T2";

export type OwnerAccessRestriction = Readonly<{
  success:false;

  status:
    | "OWNER_ACCESS_BLOCKED"
    | "OWNER_ACCESS_MAINTENANCE";

  startsAt:string;
  endsAt:string;
}>;

export function readOwnerAccessRestriction(
  value:unknown
):OwnerAccessRestriction|null {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data=value as Record<string,unknown>;

  if (
    data.success !== false ||

    (
      data.status !== "OWNER_ACCESS_BLOCKED" &&
      data.status !== "OWNER_ACCESS_MAINTENANCE"
    ) ||

    typeof data.startsAt !== "string" ||

    typeof data.endsAt !== "string"
  ) {
    return null;
  }

  for (const date of [data.startsAt,data.endsAt]) {

    if (
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString() !== date
    ) {
      return null;
    }
  }

  if (
    Date.parse(data.endsAt) <=
    Date.parse(data.startsAt)
  ) {
    return null;
  }

  if (
    "sessionToken" in data ||
    "bearerToken" in data ||
    "binding" in data ||
    "recoveryToken" in data
  ) {
    return null;
  }

  return Object.freeze({
    success:false,
    status:data.status,
    startsAt:data.startsAt,
    endsAt:data.endsAt
  });
}

export const BLOCKED_MESSAGE =
  "Your user ID is blocked.";

export const MAINTENANCE_MESSAGE =
  "Your user ID is in maintenance mode.";

export function ownerAccessMessage(
  restriction:OwnerAccessRestriction
):string {

  const prefix =
    restriction.status === "OWNER_ACCESS_BLOCKED"

      ? BLOCKED_MESSAGE

      : MAINTENANCE_MESSAGE;

  return (
    prefix + " From: " +
    formatSubscriberTime(restriction.startsAt) +
    " To: " +
    formatSubscriberTime(restriction.endsAt) +
    "."
  );
}

export function ownerAccessPopup(
  message:string
) {

  const blocked=message.startsWith(BLOCKED_MESSAGE);

  const maintenance=
    message.startsWith(MAINTENANCE_MESSAGE);

  if (!blocked && !maintenance) {
    return null;
  }

  const prefix=blocked

    ? BLOCKED_MESSAGE

    : MAINTENANCE_MESSAGE;

  return {
    title:blocked
      ? "Account Blocked"
      : "Maintenance Mode",

    description:prefix,

    detail:message.slice(prefix.length).trim(),

    action:"OK"
  };
}