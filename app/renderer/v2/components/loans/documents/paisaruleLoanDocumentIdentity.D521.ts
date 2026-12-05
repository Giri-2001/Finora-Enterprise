export const LOAN_DOCUMENT_CATEGORIES = [
  { id: "loan", title: "Loan Agreements" },
  { id: "bonds", title: "Promissory Notes" },
  { id: "vehicle", title: "Vehicle Documents" },
  { id: "collateral", title: "Gold Images" },
] as const;

export type LoanDocumentCategoryId =
  (typeof LOAN_DOCUMENT_CATEGORIES)[number]["id"];

export interface LoanDocumentIdentity {
  categoryId?: string | null;
  name?: string | null;
  originalName?: string | null;
}

export function normalizeLoanDocumentCategory(
  value: unknown,
): LoanDocumentCategoryId | null {

  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();

  // Compatibility for the existing Loan Studio category.
  // Never rewrite historical records here.
  if (normalized === "other" || normalized === "Bonds") {
    return "bonds";
  }

  switch (normalized) {
    case "loan":
    case "bonds":
    case "vehicle":
    case "collateral":
      return normalized;

    default:
      return null;
  }
}

export function getLoanDocumentCategoryTitle(
  categoryId: unknown,
): string {

  const canonical =
    normalizeLoanDocumentCategory(categoryId);

  return (
    LOAN_DOCUMENT_CATEGORIES.find(
      category => category.id === canonical,
    )?.title ?? "Uncategorized"
  );
}

function safeFilename(
  value: string | null | undefined,
): string {

  if (typeof value !== "string") {
    return "";
  }

  const basename = value.split(/[\\/]/).pop() ?? "";

  const result = basename
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, "_")
    .trim()
    .replace(/[. ]+$/, "");

  if (!result || result === "." || result === "..") {
    return "";
  }

  if (
    /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i
      .test(result)
  ) {
    return "_" + result;
  }

  return result;
}

export function getLoanDocumentDownloadName(
  document: LoanDocumentIdentity,
): string {

  const original = safeFilename(document.originalName);
  const display = safeFilename(document.name);

  if (!original) {
    return display || "Document";
  }

  if (!display || display === original) {
    return original;
  }

  const extension =
    original.match(/\.[^./]+$/)?.[0] ?? "";

  const originalStem = extension
    ? original.slice(0, -extension.length)
    : original;

  // Existing upload display names omit the extension.
  if (display === originalStem) {
    return original;
  }

  if (!extension) {
    return display;
  }

  if (
    display.toLowerCase().endsWith(
      extension.toLowerCase(),
    )
  ) {
    return display.slice(0, -extension.length) + extension;
  }

  // Retain the original file format when the owner renames it.
  const displayStem = display.replace(
    /\.(pdf|jpe?g|png|webp|gif)$/i,
    "",
  );

  return (displayStem || originalStem) + extension;
}

export function getLoanDocumentDisplayTitle(
  document: LoanDocumentIdentity,
): string {

  return (
    getLoanDocumentCategoryTitle(document.categoryId) +
    " \u2014 " +
    getLoanDocumentDownloadName(document)
  );
}