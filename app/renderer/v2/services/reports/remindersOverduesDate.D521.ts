export type ReminderStatus =
  | "DUE_IN_TWO_DAYS"
  | "DUE_IN_ONE_DAY"
  | "DUE_TODAY"
  | "OVERDUE";

export type ReminderDateState = Readonly<{
  status: ReminderStatus;
  label: string;
  tone: "green" | "yellow" | "orange" | "red";
  daysUntilDue: number;
}>;

const DAY_MS = 86400000;
const IST_OFFSET_MS = 19800000;

function calendarDay(value: string): number {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new Error("INVALID_REMINDER_DATE");
  }

  const timestamp = Date.parse(value + "T00:00:00.000Z");

  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== value
  ) {
    throw new Error("INVALID_REMINDER_DATE");
  }

  return timestamp / DAY_MS;
}

export function reminderBusinessDate(
  verifiedServerEpochMs: number,
): string {
  if (
    !Number.isSafeInteger(verifiedServerEpochMs) ||
    verifiedServerEpochMs <= 0
  ) {
    throw new Error("VERIFIED_SERVER_TIME_REQUIRED");
  }

  const shifted = new Date(
    verifiedServerEpochMs + IST_OFFSET_MS
  );

  if (!Number.isFinite(shifted.getTime())) {
    throw new Error("INVALID_SERVER_TIME");
  }

  const date = shifted.toISOString().slice(0, 10);

  calendarDay(date);

  return date;
}

export function nextReminderMidnight(
  verifiedServerEpochMs: number,
): number {
  const date = reminderBusinessDate(
    verifiedServerEpochMs
  );

  return (
    (calendarDay(date) + 1) * DAY_MS -
    IST_OFFSET_MS
  );
}

export function classifyReminderDate(
  dueDate: string,
  verifiedServerBusinessDate: string,
): ReminderDateState | null {
  const daysUntilDue =
    calendarDay(dueDate) -
    calendarDay(verifiedServerBusinessDate);

  if (daysUntilDue > 2) {
    return null;
  }

  if (daysUntilDue === 2) {
    return {
      status: "DUE_IN_TWO_DAYS",
      label: "Due in 2 days",
      tone: "green",
      daysUntilDue,
    };
  }

  if (daysUntilDue === 1) {
    return {
      status: "DUE_IN_ONE_DAY",
      label: "Due in 1 day",
      tone: "yellow",
      daysUntilDue,
    };
  }

  if (daysUntilDue === 0) {
    return {
      status: "DUE_TODAY",
      label: "Due Today",
      tone: "orange",
      daysUntilDue,
    };
  }

  const overdueDays = -daysUntilDue;

  return {
    status: "OVERDUE",
    label:
      "Overdue " +
      overdueDays +
      (overdueDays === 1 ? " Day ago" : " Days ago"),
    tone: "red",
    daysUntilDue,
  };
}