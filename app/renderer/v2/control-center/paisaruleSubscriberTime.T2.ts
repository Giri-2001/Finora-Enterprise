const IST_OFFSET = 330 * 60 * 1000;

export function istInputToUtc(value: string): string {

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw Error("Enter a valid date and time.");
  }

  const local = value + ":00.000Z";

  const time = Date.parse(local);

  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString() !== local
  ) {
    throw Error("Enter a valid calendar date.");
  }

  return new Date(time - IST_OFFSET).toISOString();
}

export function utcToIstInput(value: string | null): string {

  if (value === null) return "";

  const time = Date.parse(value);

  if (!Number.isFinite(time)) {
    throw Error("Invalid server date.");
  }

  return new Date(time + IST_OFFSET)
    .toISOString()
    .slice(0,16);
}

export function formatSubscriberTime(value: string): string {

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    throw Error("Invalid server date.");
  }

  const parts = new Intl.DateTimeFormat("en-IN",{
    timeZone:"Asia/Kolkata",
    day:"2-digit",
    month:"2-digit",
    year:"numeric",
    hour:"2-digit",
    minute:"2-digit",
    hour12:true
  }).formatToParts(date);

  const get = (type: string) =>
    parts.find(part => part.type === type)?.value || "";

  return (
    get("day") + "-" +
    get("month") + "-" +
    get("year") + " " +
    get("hour") + ":" +
    get("minute") + " " +
    get("dayPeriod").toUpperCase() + " IST"
  );
}