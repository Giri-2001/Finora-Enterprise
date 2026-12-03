export function formatPaisaruleSettingsDisplayId(
  value: string
): string {
  const letters =
    (value.match(/[a-z]/gi) ?? [])
      .slice(0, 3)
      .join("")
      .toUpperCase();

  const digits =
    (value.match(/[0-9]/g) ?? [])
      .slice(0, 3)
      .join("");

  return letters.length === 3 &&
         digits.length === 3
    ? letters + digits
    : "";
}