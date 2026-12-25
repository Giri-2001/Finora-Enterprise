import { Capacitor, registerPlugin } from "@capacitor/core";

import {
  downloadCloudLoanOriginal,
} from "../../../storage/adapters/paisaruleCloudLoanDocuments.D521";

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../../services/business/businessContextService";

import {
  getLoanDocumentCategoryTitle,
  getLoanDocumentDownloadName,
  getLoanDocumentDisplayTitle,
} from "../documents/paisaruleLoanDocumentIdentity.D521";

import { formatFinoraDateTime } from "../../../../shared/finoraDateTimeDisplay";
import {
  infoItemStyle as collectionInfoItemStyle,
  labelStyle as collectionLabelStyle,
  valueStyle as collectionValueStyle,
} from "../../collections/details/ViewCollectionDetails.styles";
// ============================================================
// FINORA ENTERPRISE OS™
//
// V2 LOANS OFFICE™
//
// VIEW LOAN DETAILS
//
// RESPONSIBILITY:
// - Display persisted Loan record
// - Read-only loan information
// - Customer information
// - Financial summary
// - Repayment information
// - Guarantor information
// - Purpose / remarks
// - Loan document evidence gallery
// - Repayment schedule
//
// IMPORTANT:
// - No business calculations
// - No persistence
// - No repository access
// - No Loan Studio dependency
// - No duplicate loan calculation
// - Read-only presentation only
// - Documents are read from the persisted Loan record
//
// VERSION : 2.0
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import { useEffect, useRef, useState } from "react";

import type { CSSProperties } from "react";

import type { Loan } from "../../customers/office/CustomerOffice/types";

import type { DocumentsStudioItem } from "../documents/DocumentsStudio";

import { loadPersistedGoldStorageState } from "../../../services/gold-loan/goldCustodyPersistenceService";

import { findCurrentGoldStorageByLoanId } from "../../../services/gold-loan/goldStorageService";

import type { GoldStorageSearchResult } from "../../../types/gold-loan/goldStorage.types";

// ============================================================
// THEME ENGINE
// ============================================================

import { useTheme } from "../../../themes/provider/ThemeProvider";

import { formatRupee } from "../../../utils/currency/formatCurrency";

import {
  responsiveMediaQuery,
  pageStyle,
  headerStyle,
  headerLeftStyle,
  backButtonStyle,
  headerAccentStyle,
  titleGroupStyle,
  titleStyle,
  subtitleStyle,
  headerMetaStyle,
  loanNumberBadgeStyle,
  contentGridStyle,
  sectionStyle,
  fullWidthSectionStyle,
  sectionHeaderStyle,
  sectionTitleStyle,
  sectionSubtitleStyle,
  infoGridStyle,
  infoItemStyle,
  infoLabelStyle,
  infoValueStyle,
  customerNameValueStyle,
  financialGridStyle,
  financialCardStyle,
  primaryFinancialCardStyle,
  outstandingFinancialCardStyle,
  financialLabelStyle,
  financialValueStyle,
  textBlockStyle,
  documentGalleryGridStyle,
  documentCardStyle,
  documentPreviewStyle,
  documentImageStyle,
  documentPdfPreviewStyle,
  documentPdfIconStyle,
  documentInfoStyle,
  documentNameStyle,
  documentTypeStyle,
  documentEmptyStyle,
  documentOpenButtonStyle,
  documentCountBadgeStyle,
  documentViewerBackdropStyle,
  documentViewerStyle,
  documentViewerHeaderStyle,
  documentViewerTitleStyle,
  documentViewerCloseStyle,
  documentViewerBodyStyle,
  documentViewerImageStyle,
  documentViewerPdfStyle,
  scheduleWrapperStyle,
  scheduleHeaderStyle,
  scheduleHeaderCellStyle,
  scheduleRowStyle,
  scheduleCellStyle,
  scheduleStatusBadgeStyle,
  scheduleEmptyStyle,
  footerStyle,
  footerBackButtonStyle,
  statusBadgeStyle,
  COLORS,
} from "./ViewLoanDetails.styles";

// ============================================================
// TYPES
// ============================================================

interface ViewLoanDetailsProps {
  loan: Loan;

  onBack: () => void;
}

// ============================================================
// HELPERS
// ============================================================

function safeNumber(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

// ============================================================
// CURRENCY
// ============================================================

function formatCurrency(value: number | undefined): string {
  return formatRupee(
    safeNumber(value),
  );
}

// ============================================================
// DATE
// ============================================================

function formatDate(value: string | undefined): string {
  if (!value) {
    return "--";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "--";
  }

  const day = String(date.getDate()).padStart(2, "0");

  const month = String(date.getMonth() + 1).padStart(2, "0");

  return `${day}/${month}/${date.getFullYear()}`;
}

// ============================================================
// LOAN TYPE
// ============================================================

function formatLoanType(loan: Loan): string {
  const value = (loan.loanType || loan.repaymentType || "")
    .trim()
    .toUpperCase();

  switch (value) {
    case "DAILY":
      return "Daily Loan";

    case "WEEKLY":
      return "Weekly Loan";

    case "MONTHLY":
      return "Monthly Loan";

    default:
      return value || "--";
  }
}

// ============================================================
// STATUS
// ============================================================

function formatStatus(status: string | undefined): string {
  const normalized = (status || "").trim().toUpperCase();

  switch (normalized) {
    case "ACTIVE":
    case "RUNNING":
      return "Running";

    case "CLOSED":
      return "Closed";

    default:
      return status || "Pending";
  }
}

// ============================================================
// SAFE TEXT
// ============================================================

function safeText(value: string | number | undefined): string {
  if (value === undefined || value === null || String(value).trim() === "") {
    return "--";
  }

  return String(value);
}

function formatGoldGrams(value: number | undefined): string {
  const grams =
    typeof value === "number" && Number.isFinite(value)
      ? value
      : 0;

  return `${grams.toFixed(3)} grams`;
}

function formatGoldPercentage(value: number | undefined): string {
  const percentage =
    typeof value === "number" && Number.isFinite(value)
      ? value
      : 0;

  return `${percentage.toFixed(2)}%`;
}

function formatGoldItemType(value: string | undefined): string {
  return value ? value.replace(/_/g, " ") : "--";
}
// ============================================================
// SCHEDULE VALUE HELPER
//
// ViewLoanDetails intentionally reads schedule values
// defensively without performing calculations.
// ============================================================

function getScheduleValue(installment: unknown, keys: string[]): unknown {
  if (!installment || typeof installment !== "object") {
    return undefined;
  }

  const record = installment as Record<string, unknown>;

  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) {
      return record[key];
    }
  }

  return undefined;
}

// ============================================================
// SCHEDULE TEXT
// ============================================================

function formatScheduleDate(value: unknown): string {
  if (typeof value !== "string") {
    return safeText(value as string | number | undefined);
  }

  return formatDate(value);
}

// ============================================================
// SCHEDULE STATUS
// ============================================================

function formatScheduleStatus(value: unknown): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();

  switch (normalized) {
    case "paid":
      return "Paid";

    case "partial":
      return "Partial";

    case "preclosed":
      return "Preclosed";

    case "overdue":
      return "Overdue";

    case "overdue paid":
      return "Overdue Paid";

    case "pending":
      return "Pending";

    default:
      return "Pending";
  }
}

// ============================================================
// SCHEDULE PAID AMOUNT
// ============================================================

function getSchedulePaidAmount(value: unknown): number {
  const amount = Number(value ?? 0);

  if (!Number.isFinite(amount)) {
    return 0;
  }

  return Math.max(0, amount);
}

// ============================================================
// SCHEDULE BALANCE
//
// Persisted outstandingBalance is preferred.
//
// Older Loan schedules may not contain outstandingBalance.
// For those records, remaining EMI value is reconstructed from
// persisted installmentAmount + paidAmount + status.
//
// Paid / Preclosed rows always have zero collectible balance.
// ============================================================

function getScheduleBalance(
  persistedBalance: unknown,
  installmentAmount: unknown,
  paidAmount: unknown,
  status: unknown,
): number | undefined {
  // PAISARULE_C130_R3_INSTALLMENT_BALANCE
  // This is an individual EMI balance, not total loan outstanding.
  const normalizedStatus = String(status ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");

  // Settled installments have no remaining collectible EMI amount.
  if (
    normalizedStatus === "paid" ||
    normalizedStatus === "overdue paid" ||
    normalizedStatus === "preclosed"
  ) {
    return 0;
  }

  const installment = Number(installmentAmount);
  const paid = getSchedulePaidAmount(paidAmount);

  const calculatedRemaining = Number.isFinite(installment)
    ? Math.max(0, installment - paid)
    : undefined;

  const storedBalance = Number(persistedBalance);

  if (
    persistedBalance !== undefined &&
    persistedBalance !== null &&
    Number.isFinite(storedBalance) &&
    storedBalance >= 0
  ) {
    // Prefer meaningful persisted remaining EMI balances.
    if (storedBalance > 0) {
      return storedBalance;
    }

    // Older schedules may persist zero even for unpaid EMIs.
    if (
      calculatedRemaining !== undefined &&
      calculatedRemaining > 0
    ) {
      return calculatedRemaining;
    }

    return 0;
  }

  return calculatedRemaining;
}

// ============================================================
// DOCUMENT SOURCE
//
// Persisted documents prefer dataUrl because the temporary
// object URL may no longer exist after the browser session.
//
// url remains as a fallback for documents that do not have
// a persisted data URL.
// ============================================================

function getDocumentSource(document: DocumentsStudioItem): string {
  return document.dataUrl || document.url || "";
}

// ============================================================
// DOCUMENT TYPE LABEL
// ============================================================

function getDocumentTypeLabel(document: DocumentsStudioItem): string {
  if (document.type === "pdf") {
    return "PDF";
  }

  if (document.mimeType) {
    const mimeType = document.mimeType.toLowerCase();

    if (mimeType.includes("webp")) {
      return "WEBP";
    }

    if (mimeType.includes("png")) {
      return "PNG";
    }

    if (mimeType.includes("gif")) {
      return "GIF";
    }

    if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
      return "JPG";
    }
  }

  return "IMAGE";
}

// ============================================================
// COMPONENT
// ============================================================

type ThemeStyle = CSSProperties & Record<`--${string}`, string>;

// PAISARULE T77A - Server-persisted cloud identity.
// Optional fields preserve existing legacy document compatibility.

type CloudAwareLoanDocument = DocumentsStudioItem & {
  mediaId?: string;
  sha256?: string;
};

export default function ViewLoanDetails({
  loan,
  onBack,
}: ViewLoanDetailsProps) {
  // ==========================================================
  // FINORA THEME ENGINE
  //
  // Theme controls visual appearance only.
  // Existing page geometry and behaviour remain unchanged.
  // ==========================================================

  const { theme } = useTheme();

  const themeVariables: ThemeStyle = {
    "--finora-theme-brand-primary": theme.colors.brand.primary,

    "--finora-theme-brand-secondary": theme.colors.brand.secondary,

    "--finora-theme-brand-accent": theme.colors.brand.accent,

    "--finora-theme-brand-accent-soft": theme.colors.brand.accentSoft,

    "--finora-theme-background-page": theme.colors.background.page,

    "--finora-theme-page": theme.colors.background.page,

    "--finora-theme-background-surface": theme.colors.background.surface,

    "--finora-theme-surface": theme.colors.background.surface,

    "--finora-theme-background-surface-muted":
      theme.colors.background.surfaceMuted,

    "--finora-theme-surface-muted": theme.colors.background.surfaceMuted,

    "--finora-theme-surface-strong": theme.colors.background.surfaceStrong,

    "--finora-theme-text-primary": theme.colors.text.primary,

    "--finora-theme-text-secondary": theme.colors.text.secondary,

    "--finora-theme-text-muted": theme.colors.text.muted,

    "--finora-theme-text-inverse": theme.colors.text.inverse,

    "--finora-theme-border-default": theme.colors.border.default,

    "--finora-theme-border-strong": theme.colors.border.strong,

    "--finora-theme-border-subtle": theme.colors.border.subtle,

    "--finora-theme-focus": theme.colors.border.focus,

    "--finora-theme-success": theme.colors.status.success,

    "--finora-theme-success-soft": theme.colors.status.successSoft,

    "--finora-theme-warning": theme.colors.status.warning,

    "--finora-theme-warning-soft": theme.colors.status.warningSoft,

    "--finora-theme-danger": theme.colors.status.danger,

    "--finora-theme-danger-soft": theme.colors.status.dangerSoft,

    "--finora-theme-info": theme.colors.status.info,

    "--finora-theme-info-soft": theme.colors.status.infoSoft,

    "--finora-theme-overlay-shadow": theme.colors.overlay.shadow,

    "--finora-theme-overlay-backdrop": theme.colors.overlay.backdrop,
  };

  // ==========================================================
  // DERIVED DISPLAY VALUES
  // ==========================================================

  const loanNumber = loan.loanNumber || loan.id || "--";

  // PAISARULE B05-R4: presentation only.
  // Never replace authoritative Loan or Customer record IDs.
  const displayLoanNumber = loanNumber.replace(
    /^FIN-LOAN-(\d{6})-(\d{3})$/i,
    "PAISA-LOAN-$1-$2",
  );

  const displayCustomerId = safeText(loan.customerId).replace(
    /^FIN-CUS-(\d{6})$/i,
    "PAISA-CUS-$1",
  );

  const status = formatStatus(loan.status);

  const loanType = formatLoanType(loan);

  const schedule = Array.isArray(loan.schedule) ? loan.schedule : [];

  const documents = Array.isArray(loan.documents) ? loan.documents : [];

  const goldStepOne = loan.goldStepOne;

    // PAISARULE_R188_PRIVATE_THUMBNAILS
    const [cloudThumbnails, setCloudThumbnails] =
        useState<Record<string, string>>({});

    const thumbnailManifest = JSON.stringify(
        (documents as CloudAwareLoanDocument[])
            .filter(item =>
                item.persistenceMode === "cloud" &&
                item.type === "image"
            )
            .map(item => ({
                id: item.id,
                mediaId: item.mediaId,
                sha256: item.sha256,
                size: item.size,
                customerId: item.customerId,
                mimeType: item.mimeType,
                originalName: item.originalName
            }))
    );

    useEffect(() => {
        const controller = new AbortController();
        const scope = getPaisaruleVerifiedNumberingScope();
        const scopeKey = scope ? JSON.stringify(scope) : "";
        const urls = new Set<string>();
        let stopped = false;

        setCloudThumbnails({});

        const isCurrent = () =>
            !stopped &&
            !controller.signal.aborted &&
            Boolean(scopeKey) &&
            JSON.stringify(
                getPaisaruleVerifiedNumberingScope()
            ) === scopeKey;

        function dispose() {
            stopped = true;
            controller.abort();

            for (const url of urls) {
                URL.revokeObjectURL(url);
            }

            urls.clear();
        }

        if (
            !scope ||
            !/^[a-f0-9]{64}$/.test(scope.binding)
        ) {
            return dispose;
        }

        const binding = scope.binding;

        const expectedCustomerId = loan.customerId;

        if (
            typeof expectedCustomerId !== "string" ||
            !expectedCustomerId.trim()
        ) {
            return dispose;
        }

        const timer = window.setInterval(() => {
            if (!isCurrent()) {
                window.clearInterval(timer);
                dispose();
                setCloudThumbnails({});
            }
        }, 500);

        void (async () => {
            const items = JSON.parse(
                thumbnailManifest
            ) as CloudAwareLoanDocument[];

            // Sequential loading limits memory and traffic.
            for (const item of items) {
                if (!isCurrent()) break;

                if (
                    item.customerId !== expectedCustomerId ||
                    !item.mediaId ||
                    !item.sha256 ||
                    typeof item.size !== "number" ||
                    !Number.isSafeInteger(item.size) ||
                    item.size < 1
                ) continue;

                try {
                    const result =
                        await downloadCloudLoanOriginal({
                            loanId: loan.id,
                            customerId: expectedCustomerId,
                            mediaId: item.mediaId,
                            expectedSha256: item.sha256,
                            expectedSize: item.size,
                            browserBinding: binding
                        }, {
                            signal: controller.signal
                        });

                    if (!isCurrent()) break;

                    if (
                        result.originalName !== item.originalName ||
                        result.mimeType !== item.mimeType
                    ) continue;

                    const url = URL.createObjectURL(result.blob);

                    urls.add(url);

                    setCloudThumbnails(previous => ({
                        ...previous,
                        [item.id]: url
                    }));

                } catch {
                    // Keep the original secure open/download
                    // action available if a thumbnail fails.
                    if (!isCurrent()) break;
                }
            }
        })();

        return () => {
            window.clearInterval(timer);
            dispose();
        };

    }, [loan.id, loan.customerId, thumbnailManifest]);

  // ==========================================================
  // DOCUMENT VIEWER
  //
  // The gallery is read-only.
  //
  // Images open inside the FINORA viewer.
  // PDFs open in the browser PDF viewer.
  // ==========================================================

  const [goldCustodyLocation, setGoldCustodyLocation] =
    useState<GoldStorageSearchResult | null>(null);

  const [viewerDocument, setViewerDocument] =
    useState<DocumentsStudioItem | null>(null);

  // PAISARULE T77 - Private Website document lifecycle.

  const privateRequestRef =
    useRef<AbortController | null>(null);

  const privatePreviewRef =
    useRef<string | null>(null);

  const privateScopeRef =
    useRef<string | null>(null);

  const [documentBusy, setDocumentBusy] =
    useState(false);

  const [documentError, setDocumentError] =
    useState("");

  const currentLoanRef = useRef(loan);

  currentLoanRef.current = loan;

  function getPrivateScopeKey(): string | null {

    const scope = getPaisaruleVerifiedNumberingScope();

    return scope ? JSON.stringify(scope) : null;
  }

  function releasePrivatePreview(): void {

    if (privatePreviewRef.current) {

      URL.revokeObjectURL(
        privatePreviewRef.current,
      );

      privatePreviewRef.current = null;
    }

    privateScopeRef.current = null;
  }

  useEffect(() => {

    function clearPrivateDocument(): void {

      privateRequestRef.current?.abort();

      privateRequestRef.current = null;

      if (privatePreviewRef.current) {

        URL.revokeObjectURL(
          privatePreviewRef.current,
        );

        privatePreviewRef.current = null;
      }

      privateScopeRef.current = null;

      setViewerDocument(null);

      setDocumentBusy(false);

      setDocumentError("");
    }

    clearPrivateDocument();

    const timer = window.setInterval(() => {

      const expected = privateScopeRef.current;

      if (
        expected !== null &&
        getPrivateScopeKey() !== expected
      ) {

        clearPrivateDocument();
      }

    }, 500);

    return () => {

      window.clearInterval(timer);

      privateRequestRef.current?.abort();

      privateRequestRef.current = null;

      if (privatePreviewRef.current) {

        URL.revokeObjectURL(
          privatePreviewRef.current,
        );

        privatePreviewRef.current = null;
      }

      privateScopeRef.current = null;
    };

  }, [loan.id, loan.customerId]);

  useEffect(() => {
    let cancelled = false;

    async function loadGoldCustodyLocation(): Promise<void> {
      const loanId = String(loan.id ?? "").trim();

      if (!loanId) {
        if (!cancelled) {
          setGoldCustodyLocation(null);
        }

        return;
      }

      const result = await loadPersistedGoldStorageState();

      if (cancelled) {
        return;
      }

      if (!result.success || !result.state) {
        setGoldCustodyLocation(null);

        return;
      }

      setGoldCustodyLocation(
        findCurrentGoldStorageByLoanId(result.state, loanId),
      );
    }

    void loadGoldCustodyLocation();

    return () => {
      cancelled = true;
    };
  }, [loan.id]);

  // ==========================================================
  // DOCUMENT OPEN
  // ==========================================================

  function isPrivateCloudDocument(
    document: CloudAwareLoanDocument,
  ): boolean {

    return document.persistenceMode === "cloud" ||
      Boolean(document.mediaId);
  }

  async function handlePrivateDocument(
    document: CloudAwareLoanDocument,
    action: "open" | "download",
  ): Promise<void> {

    if (privateRequestRef.current) {

      return;
    }

    const scope =
      getPaisaruleVerifiedNumberingScope();

    const scopeKey =
      getPrivateScopeKey();

    if (
      !scope ||
      !scopeKey ||
      !loan.id ||
      !loan.customerId ||
      typeof document.mediaId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(document.mediaId) ||
      typeof document.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(document.sha256) ||
      !Number.isSafeInteger(document.size) ||
      typeof document.size !== "number" ||
      document.size < 1 ||
      document.customerId !== loan.customerId
    ) {

      setDocumentError(
        "Private document identity is unavailable. Reopen this loan.",
      );

      return;
    }

    // Read the existing verified scope without exposing it
    // to logs or persistent browser storage.

    const browserBinding = scope.binding;

    if (
      typeof browserBinding !== "string" ||
      !/^[a-f0-9]{64}$/.test(browserBinding)
    ) {

      setDocumentError(
        "Session verification is unavailable. Please sign in again.",
      );

      return;
    }

    const controller = new AbortController();

    privateRequestRef.current = controller;

    releasePrivatePreview();

    setViewerDocument(null);

    privateScopeRef.current = scopeKey;

    setDocumentBusy(true);

    setDocumentError("");

    const expectedLoanId = loan.id;

    const expectedCustomerId = loan.customerId;

    function isCurrent(): boolean {

      return (
        !controller.signal.aborted &&
        privateRequestRef.current === controller &&
        getPrivateScopeKey() === scopeKey &&
        currentLoanRef.current.id === expectedLoanId &&
        currentLoanRef.current.customerId === expectedCustomerId
      );
    }

    try {

      const result = await downloadCloudLoanOriginal({

        loanId: expectedLoanId,

        customerId: expectedCustomerId,

        mediaId: document.mediaId,

        expectedSha256: document.sha256,

        expectedSize: document.size,

        browserBinding,

      },{

        signal: controller.signal,
      });

      if (!isCurrent()) {

        return;
      }

      if (
        result.originalName !== document.originalName ||
        result.mimeType !== document.mimeType
      ) {

        throw new Error(
          "PRIVATE_DOCUMENT_METADATA_MISMATCH",
        );
      }

      if (
        action === "download" &&
        Capacitor.isNativePlatform() &&
        Capacitor.getPlatform() === "android"
      ) {
        // F8-D2-E2: Export verified original bytes only.
        const bytes = new Uint8Array(
          await result.blob.arrayBuffer()
        );

        try {
          if (!isCurrent()) {
            return;
          }

          if (
            bytes.length !== document.size ||
            bytes.length < 12 ||
            bytes.length > 8 * 1024 * 1024 ||
            typeof document.sha256 !== "string" ||
            !/^[a-fA-F0-9]{64}$/.test(document.sha256) ||
            !/^[a-f0-9]{64}$/.test(browserBinding)
          ) {
            throw new Error("ORIGINAL_EXPORT_METADATA_INVALID");
          }

          const extensions: Record<string, string> = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
            "application/pdf": ".pdf",
          };

          const extension = extensions[result.mimeType];

          if (!extension) {
            throw new Error("ORIGINAL_EXPORT_MIME_INVALID");
          }

          const requestedName = getLoanDocumentDownloadName({
            originalName: result.originalName,
            name: result.originalName,
          });

          let stem = requestedName
            .replace(/\.[^.]*$/, "")
            .replace(/[^A-Za-z0-9_. -]/g, "_")
            .replace(/\.{2,}/g, "_")
            .replace(/^[^A-Za-z0-9_]+/, "")
            .replace(/[. ]+$/, "")
            .slice(0, 160);

          if (
            !stem ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
              .test(stem)
          ) {
            stem = "PAISARULE_Original";
          }

          const fileName =
            stem +
            (
              result.mimeType === "image/jpeg" &&
              /\.jpeg$/i.test(requestedName)
                ? ".jpeg"
                : extension
            );

          let binary = "";

          for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary += String.fromCharCode(
              ...bytes.subarray(offset, offset + 8192)
            );
          }

          const dataBase64 = window.btoa(binary);
          binary = "";

          if (!isCurrent()) {
            return;
          }

          const native = registerPlugin<{
            saveOriginalAs(request: {
              binding: string;
              fileName: string;
              mimeType: string;
              dataBase64: string;
              sha256: string;
              size: number;
            }): Promise<{
              success: boolean;
              cancelled?: boolean;
              size?: number;
            }>;
          }>("PaisarulePdf");

          const saved = await native.saveOriginalAs({
            binding: browserBinding,
            fileName,
            mimeType: result.mimeType,
            dataBase64,
            sha256: document.sha256,
            size: bytes.length,
          });

          if (!isCurrent()) {
            return;
          }

          if (
            saved?.cancelled === true &&
            saved.success === false
          ) {
            return;
          }

          if (
            saved?.success !== true ||
            saved.cancelled === true ||
            saved.size !== bytes.length
          ) {
            throw new Error("ORIGINAL_EXPORT_NOT_CONFIRMED");
          }

          return;
        } finally {
          bytes.fill(0);
        }
      }

if (action === "download") {
        // F8-D2-E3-C: Restricted Windows original export.
        const windowsBridge = (
          window as unknown as {
            paisaruleNativeOriginalDocument?: {
              saveOriginal(request: {
                binding: string;
                fileName: string;
                mimeType: string;
                dataBase64: string;
                sha256: string;
                size: number;
              }): Promise<{
                success: boolean;
                cancelled?: boolean;
                savedSize?: number;
              }>;
            };
          }
        ).paisaruleNativeOriginalDocument;

        const windowsRuntime =
          /Electron\//i.test(window.navigator.userAgent) ||
          windowsBridge !== undefined;

        if (windowsRuntime) {
          if (
            !windowsBridge ||
            typeof windowsBridge.saveOriginal !== "function"
          ) {
            throw new Error("WINDOWS_ORIGINAL_BRIDGE_UNAVAILABLE");
          }

          if (!isCurrent()) {
            return;
          }

          if (
            !Number.isSafeInteger(document.size) ||
            document.size < 1 ||
            document.size > 16 * 1024 * 1024 ||
            result.blob.size !== document.size ||
            typeof document.sha256 !== "string" ||
            !/^[a-fA-F0-9]{64}$/.test(document.sha256) ||
            !/^[a-f0-9]{64}$/.test(browserBinding)
          ) {
            throw new Error("WINDOWS_ORIGINAL_METADATA_INVALID");
          }

          const extensions: Record<string, string> = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
            "application/pdf": ".pdf",
          };

          const extension = extensions[result.mimeType];

          if (!extension) {
            throw new Error("WINDOWS_ORIGINAL_MIME_INVALID");
          }

          const requestedName = getLoanDocumentDownloadName({
            originalName: result.originalName,
            name: result.originalName,
          });

          let stem = requestedName
            .replace(/\.[^.]*$/, "")
            .replace(/[^A-Za-z0-9_. -]/g, "_")
            .replace(/\.{2,}/g, "_")
            .replace(/^[^A-Za-z0-9_]+/, "")
            .slice(0, 160)
            .replace(/[. ]+$/, "");

          if (
            !stem ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
              .test(stem)
          ) {
            stem = "PAISARULE_Original";
          }

          const fileName =
            stem +
            (
              result.mimeType === "image/jpeg" &&
              /\.jpeg$/i.test(requestedName)
                ? ".jpeg"
                : extension
            );

          const bytes = new Uint8Array(
            await result.blob.arrayBuffer()
          );

          try {
            if (!isCurrent()) {
              return;
            }

            if (bytes.length !== document.size) {
              throw new Error("WINDOWS_ORIGINAL_SIZE_CHANGED");
            }

            let binary = "";

            for (
              let offset = 0;
              offset < bytes.length;
              offset += 8192
            ) {
              binary += String.fromCharCode(
                ...bytes.subarray(offset, offset + 8192)
              );
            }

            const dataBase64 = window.btoa(binary);
            binary = "";

            if (!isCurrent()) {
              return;
            }

            const saved = await windowsBridge.saveOriginal({
              binding: browserBinding,
              fileName,
              mimeType: result.mimeType,
              dataBase64,
              sha256: document.sha256.toLowerCase(),
              size: bytes.length,
            });

            if (!isCurrent()) {
              return;
            }

            if (
              saved?.success === false &&
              saved.cancelled === true
            ) {
              return;
            }

            if (
              saved?.success !== true ||
              saved.cancelled === true ||
              saved.savedSize !== bytes.length
            ) {
              throw new Error("WINDOWS_ORIGINAL_SAVE_NOT_CONFIRMED");
            }

            return;
          } finally {
            bytes.fill(0);
          }
        }
      }

      const objectUrl =
        URL.createObjectURL(result.blob);

      if (action === "download") {

        const anchor =
          window.document.createElement("a");

        try {

          anchor.href = objectUrl;

          anchor.download =
            getLoanDocumentDownloadName({
              originalName: result.originalName,
              name: result.originalName,
            });

          anchor.style.display = "none";

          window.document.body.appendChild(anchor);

          anchor.click();

        } finally {

          anchor.remove();

          window.setTimeout(() => {

            URL.revokeObjectURL(objectUrl);

          }, 30000);
        }

      } else {

        privatePreviewRef.current = objectUrl;

        privateScopeRef.current = scopeKey;

        setViewerDocument({

          ...document,

          url: objectUrl,

          dataUrl: undefined,
        });
      }

    } catch {

      if (isCurrent()) {

        setDocumentError(
          "Unable to open or download the original document. Please try again.",
        );
      }

    } finally {

      if (
        privateRequestRef.current === controller
      ) {

        privateRequestRef.current = null;

        setDocumentBusy(false);

        if (!privatePreviewRef.current) {

          privateScopeRef.current = null;
        }
      }
    }
  }

  function handleDocumentOpen(document: DocumentsStudioItem): void {

    if (documentBusy) {

      return;
    }

    if (isPrivateCloudDocument(document)) {

      void handlePrivateDocument(
        document,
        "open",
      );

      return;
    }

    const source = getDocumentSource(document);

    if (!source) {

      return;
    }

    releasePrivatePreview();

    setViewerDocument(document);
  }

  // ==========================================================
  // CLOSE DOCUMENT VIEWER
  // ==========================================================

  function closeDocumentViewer(): void {
    privateRequestRef.current?.abort();
    privateRequestRef.current = null;
    releasePrivatePreview();
    setDocumentBusy(false);
    setViewerDocument(null);
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <div
      className="finora-view-loan-page"
      style={{
        ...pageStyle,
        ...themeVariables,
      }}
    >
      {/* ====================================================
          HEADER
      ==================================================== */}

      <header className="finora-view-loan-header" style={headerStyle}>
        <div className="finora-view-loan-header-left" style={headerLeftStyle}>
          <button type="button" onClick={onBack} style={backButtonStyle}>
            ← Back
          </button>

          <div style={headerAccentStyle} aria-hidden="true" />

          <div className="finora-view-loan-title-group" style={titleGroupStyle}>
            <h1 className="finora-view-loan-title" style={titleStyle}>
              View Loan Details
            </h1>

            <p className="finora-view-loan-subtitle" style={subtitleStyle}>
              Read-only loan information and repayment overview.
            </p>
          </div>
        </div>

        <div className="finora-view-loan-header-meta" style={headerMetaStyle}>
          <span style={loanNumberBadgeStyle}>{displayLoanNumber}</span>

          <span
            style={{
              ...statusBadgeStyle(loan.status),
              ...(status === "Closed"
                ? {
                    borderColor: COLORS.danger,
                    background: COLORS.dangerSoft,
                    color: COLORS.danger,
                  }
                : {}),
            }}
          >
            {status}
          </span>
        </div>
      </header>

      {/* ====================================================
          MAIN CONTENT
      ==================================================== */}

      <div className="finora-view-loan-content-grid" style={contentGridStyle}>
        {/* ==================================================
            LEFT COLUMN
        ================================================== */}

        <div className="finora-view-loan-column">
          {/* ================================================
              CUSTOMER
          ================================================ */}

          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Customer Information</h2>

                <p style={sectionSubtitleStyle}>
                  Customer identity linked to this loan.
                </p>
              </div>
            </div>

            <div className="finora-view-loan-info-grid" style={infoGridStyle}>
              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Customer Name</span>

                <strong style={customerNameValueStyle}>
                  {safeText(loan.customerName)}
                </strong>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Customer ID</span>

                <span style={infoValueStyle}>{displayCustomerId}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Phone Number</span>

                <span style={infoValueStyle}>{safeText(loan.phoneNumber)}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Loan Number</span>

                <span style={infoValueStyle}>{displayLoanNumber}</span>
              </div>
            </div>
          </section>

          {/* ================================================
              LOAN INFORMATION
          ================================================ */}

          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Loan Information</h2>

                <p style={sectionSubtitleStyle}>
                  Core configuration saved with the loan.
                </p>
              </div>
            </div>

            <div className="finora-view-loan-info-grid" style={infoGridStyle}>
              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Loan Type</span>

                <span style={infoValueStyle}>{loanType}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Status</span>

                <span style={infoValueStyle}>{status}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Interest</span>

                <span style={infoValueStyle}>{safeNumber(loan.interest)}%</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Repayment Type</span>

                <span style={infoValueStyle}>
                  {safeText(loan.repaymentType)}
                </span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Duration</span>

                <span style={infoValueStyle}>
                  {loan.duration !== undefined
                    ? `${loan.duration} ${loan.durationType || ""}`.trim()
                    : "--"}
                </span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Loan Date</span>

                <span style={infoValueStyle}>{formatDate(loan.loanDate)}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Due / Maturity Date</span>

                <span style={infoValueStyle}>{formatDate(loan.dueDate)}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Loan Title</span>

                <span style={infoValueStyle}>{safeText(loan.title)}</span>
              </div>
            </div>
          </section>

          {/* ================================================
              PURPOSE / REMARKS
          ================================================ */}

          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Purpose & Remarks</h2>
              </div>
            </div>

            <div className="finora-view-loan-text-grid">
              <div>
                <span style={infoLabelStyle}>Purpose</span>

                <div style={textBlockStyle}>{safeText(loan.purpose)}</div>
              </div>

              <div>
                <span style={infoLabelStyle}>Remarks</span>

                <div style={textBlockStyle}>{safeText(loan.remarks)}</div>
              </div>
            </div>
          </section>

          {/* ================================================
              GOLD LOAN DETAILS — READ ONLY
          ================================================ */}

          {goldStepOne ? (
            <section style={sectionStyle}>
              <div
                className="finora-view-loan-section-header"
                style={sectionHeaderStyle}
              >
                <div>
                  <h2 style={{ ...sectionTitleStyle, fontSize: "15px", fontWeight: 750 }}>Gold Loan Details</h2>

                  <p style={sectionSubtitleStyle}>
                    Gold valuation and pledged item details saved with this loan.
                  </p>
                </div>
              </div>

              <div className="finora-view-loan-info-grid" style={infoGridStyle}>
                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Gold Items</span>
                  <strong>
                    {goldStepOne.items
                      .map(
                        (item) =>
                          item.itemName ||
                          formatGoldItemType(item.itemType),
                      )
                      .join(", ") || "--"}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Gold Weight</span>
                  <strong>
                    {formatGoldGrams(
                      goldStepOne.totals.totalGrossWeightGrams,
                    )}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Stone Weight</span>
                  <strong>
                    {formatGoldGrams(
                      goldStepOne.totals.totalStoneWeightGrams,
                    )}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Other Deduction Weight</span>
                  <strong>
                    {formatGoldGrams(
                      goldStepOne.totals.totalOtherDeductionWeightGrams,
                    )}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Net Gold Weight</span>
                  <strong>
                    {formatGoldGrams(
                      goldStepOne.totals.totalNetWeightGrams,
                    )}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>
                    Effective Fine Gold Weight
                  </span>
                  <strong>
                    {formatGoldGrams(
                      goldStepOne.totals.totalFineGoldWeightGrams,
                    )}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Assessed Gold Value</span>
                  <strong>
                    {formatCurrency(goldStepOne.valuation.assessedValue)}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Maximum LTV</span>
                  <strong>
                    {formatGoldPercentage(
                      goldStepOne.valuation.maxLtvPercentage,
                    )}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Eligible Loan Amount</span>
                  <strong>
                    {formatCurrency(goldStepOne.valuation.eligibleAmount)}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Requested Amount</span>
                  <strong>
                    {formatCurrency(goldStepOne.amounts.requestedAmount)}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Sanctioned Amount</span>
                  <strong>
                    {formatCurrency(goldStepOne.amounts.sanctionedAmount)}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Valuer Name</span>
                  <strong>{safeText(goldStepOne.valuer.name)}</strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Valuation Date</span>
                  <strong>
                    {formatDate(goldStepOne.valuer.valuationDate)}
                  </strong>
                </div>
              </div>

              {goldStepOne.items.map((item, index) => (
                <div
                  key={item.id || String(index)}
                  style={{
                    ...infoItemStyle,
                    marginTop: "12px",
                  }}
                >
                  <span style={infoLabelStyle}>
                    Gold Item {index + 1}
                  </span>

                  <div className="finora-view-loan-info-grid" style={infoGridStyle}>
                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Item Name</span>
                      <strong>{safeText(item.itemName)}</strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Gross Weight</span>
                      <strong>{formatGoldGrams(item.grossWeightGrams)}</strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Stone Weight</span>
                      <strong>{formatGoldGrams(item.stoneWeightGrams)}</strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Other Deduction</span>
                      <strong>
                        {formatGoldGrams(
                          item.otherDeductionWeightGrams,
                        )}
                      </strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Net Gold Weight</span>
                      <strong>{formatGoldGrams(item.netWeightGrams)}</strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>
                        Effective Fine Gold Weight
                      </span>
                      <strong>
                        {formatGoldGrams(item.fineGoldWeightGrams)}
                      </strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Purity</span>
                      <strong>
                        {item.purityKarat}K /{" "}
                        {formatGoldPercentage(item.purityPercentage)}
                      </strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Assessed Value</span>
                      <strong>{formatCurrency(item.assessedValue)}</strong>
                    </div>
                  </div>
                </div>
              ))}
            </section>
          ) : null}
{/* ================================================
              GOLD CUSTODY LOCATION — READ ONLY
================================================ */}

          {goldCustodyLocation ? (
            <section style={sectionStyle}>
              <div
                className="finora-view-loan-section-header"
                style={sectionHeaderStyle}
              >
                <div>
                  <h2 style={{ ...sectionTitleStyle, fontSize: "15px", fontWeight: 750 }}>Gold Custody Location</h2>

                  <p style={sectionSubtitleStyle}>
                    Current physical location of the pledged Gold packet.
                  </p>
                </div>
              </div>

              <div className="finora-view-loan-info-grid" style={infoGridStyle}>
                {goldStepOne ? (
                  <>
                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Gold Item</span>
                      <strong>
                        {goldStepOne.items
                          .map(
                            (item) =>
                              item.itemName ||
                              formatGoldItemType(item.itemType),
                          )
                          .join(", ") || "--"}
                      </strong>
                    </div>

                    <div style={infoItemStyle}>
                      <span style={infoLabelStyle}>Gold Weight</span>
                      <strong>
                        {formatGoldGrams(goldStepOne.totals.totalGrossWeightGrams)}
                        {" \u2192 "}
                        {formatGoldGrams(goldStepOne.totals.totalNetWeightGrams)}
                      </strong>
                    </div>
                  </>
                ) : null}

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Custody Status</span>

                  <strong>{goldCustodyLocation.custodyStatus}</strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Locker Room</span>

                  <strong>
                    {goldCustodyLocation.location.roomName || "--"}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Locker / Beeruva</span>

                  <strong>
                    {goldCustodyLocation.location.lockerName || "--"}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Rack</span>

                  <strong>
                    {goldCustodyLocation.location.rackName || "--"}
                  </strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Bag / Packet</span>

                  <strong>{goldCustodyLocation.location.bagNumber}</strong>
                </div>

                <div style={infoItemStyle}>
                  <span style={infoLabelStyle}>Location Code</span>

                  <strong>
                    {goldCustodyLocation.locationCode.fullCode || "--"}
                  </strong>
                </div>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Physical Direction</span>

                <strong>
                  {goldCustodyLocation.location.roomName}
                  {" → "}
                  {goldCustodyLocation.location.lockerName}
                  {" → "}
                  {goldCustodyLocation.location.rackName}
                  {" → Bag / Packet "}
                  {goldCustodyLocation.location.bagNumber}
                </strong>
              </div>
            </section>
          ) : null}

          {/* ================================================
              LOAN DOCUMENTS / EVIDENCE
          ================================================ */}

          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Loan Documents / Evidence</h2>

                <p style={sectionSubtitleStyle}>
                  Documents persisted with this loan.
                </p>
              </div>

              <span
                className="finora-view-loan-document-count"
                style={documentCountBadgeStyle}
              >
                {documents.length}{" "}
                {documents.length === 1 ? "document" : "documents"}
              </span>
            </div>

            {documentBusy && (
              <div
                role="status"
                style={documentTypeStyle}
              >
                Loading original document...
              </div>
            )}

            {documentError && (
              <div
                role="alert"
                style={{
                  ...documentTypeStyle,
                  color: COLORS.danger,
                }}
              >
                {documentError}
              </div>
            )}

            {documents.length === 0 ? (
              <div style={documentEmptyStyle}>
                No loan documents are currently stored for this loan.
              </div>
            ) : (
              <div
                className="finora-loan-document-gallery"
                style={documentGalleryGridStyle}
              >
                {documents.map((document) => {
                  const source = isPrivateCloudDocument(document)
        ? (cloudThumbnails[document.id] ?? "")
        : getDocumentSource(document);

                  const typeLabel = getDocumentTypeLabel(document);

                  return (
                    <article key={document.id} style={documentCardStyle}>
                      <button
                        type="button"
                        disabled={documentBusy}
                        onClick={() => handleDocumentOpen(document)}
                        style={documentPreviewStyle}
                        aria-label={`Open ${getLoanDocumentDownloadName(document)}`}
                      >
                        {document.type === "image" ? (
                          source ? (
                            <img
                              src={source}
                              alt={getLoanDocumentDownloadName(document)}
                              style={documentImageStyle}
                            />
                          ) : (
                            <div style={documentPdfPreviewStyle}>
                              <span style={documentPdfIconStyle}>IMG</span>
                            </div>
                          )
                        ) : (
                          <div style={documentPdfPreviewStyle}>
                            <span style={documentPdfIconStyle}>PDF</span>
                          </div>
                        )}
                      </button>

                      <div style={documentInfoStyle}>
                        <div style={documentNameStyle} title={getLoanDocumentDownloadName(document)}>
                          {getLoanDocumentDownloadName(document)}
                        </div>

                        <div style={documentTypeStyle}>{getLoanDocumentCategoryTitle(document.categoryId)} - {typeLabel}</div>

                        {!isPrivateCloudDocument(document) && (
        <button
                          type="button"
                          disabled={documentBusy}
                        onClick={() => handleDocumentOpen(document)}
                          style={documentOpenButtonStyle}
                        >
                          {document.type === "pdf" ? "Open PDF" : "View"}
                        </button>
    )}

                        {isPrivateCloudDocument(document) && (
                          <button
                            type="button"
                            disabled={documentBusy}
                            onClick={() => {
                              void handlePrivateDocument(
                                document,
                                "download",
                              );
                            }}
                            style={{
                              ...documentOpenButtonStyle,
                              marginTop: 0,
                            }}
                          >
                            Download Original
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* ==================================================
            RIGHT COLUMN
        ================================================== */}

        <div className="finora-view-loan-column">
          {/* ================================================
              FINANCIAL SUMMARY
          ================================================ */}

          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Financial Summary</h2>

                <p style={sectionSubtitleStyle}>
                  Persisted loan financial values.
                </p>
              </div>
            </div>

            <div
              className="finora-view-loan-financial-grid"
              style={financialGridStyle}
            >
              <div style={primaryFinancialCardStyle}>
                <span style={financialLabelStyle}>Principal</span>

                <strong style={financialValueStyle}>
                  {formatCurrency(loan.amount)}
                </strong>
              </div>

              <div style={outstandingFinancialCardStyle}>
                <span style={financialLabelStyle}>Outstanding</span>

                <strong style={financialValueStyle}>
                  {formatCurrency(loan.outstanding)}
                </strong>
              </div>

              <div style={financialCardStyle}>
                <span style={financialLabelStyle}>Processing Fee</span>

                <strong style={financialValueStyle}>
                  {formatCurrency(loan.processingFee)}
                </strong>
              </div>

              <div style={financialCardStyle}>
                <span style={financialLabelStyle}>Advance Deduction</span>

                <strong style={financialValueStyle}>
                  {formatCurrency(loan.advanceDeduction)}
                </strong>
              </div>

              <div style={primaryFinancialCardStyle}>
                <span style={financialLabelStyle}>Net Disbursement</span>

                <strong style={financialValueStyle}>
                  {formatCurrency(loan.netDisbursement)}
                </strong>
              </div>

              <div style={financialCardStyle}>
                <span style={financialLabelStyle}>Late Fee</span>

                <strong style={financialValueStyle}>
                  {formatCurrency(loan.lateFee)}
                </strong>
              </div>
            </div>
          </section>

          {/* ================================================
              GUARANTOR
          ================================================ */}

                    {/* C119-R7: Immutable Loan Creation Time */}
          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Generated At</h2>
                <p style={sectionSubtitleStyle}>
                  Server-recorded time when this loan was created.
                </p>
              </div>
            </div>

            <div
              className="finora-view-loan-info-grid"
              style={infoGridStyle}
            >
              <div style={collectionInfoItemStyle}>
                <span style={collectionLabelStyle}>Generated At</span>
                <span style={collectionValueStyle}>
                  {loan.createdAt
                    ? formatPaisaruleServerTimestamp(loan.createdAt)
                    : "Not available"}
                </span>
              </div>
            </div>
          </section>
<section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Guarantor</h2>

                <p style={sectionSubtitleStyle}>
                  Guarantor information recorded for this loan.
                </p>
              </div>
            </div>

            <div className="finora-view-loan-info-grid" style={infoGridStyle}>
              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Guarantor Name</span>

                <span style={infoValueStyle}>{safeText(loan.guarantor)}</span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Guarantor Mobile Number</span>

                <span style={infoValueStyle}>{safeText(loan.guarantorPhone)}</span>
              </div>
            </div>
          </section>

          {/* ================================================
              REPAYMENT
          ================================================ */}

          <section style={sectionStyle}>
            <div
              className="finora-view-loan-section-header"
              style={sectionHeaderStyle}
            >
              <div>
                <h2 style={sectionTitleStyle}>Repayment</h2>

                <p style={sectionSubtitleStyle}>
                  Current repayment configuration.
                </p>
              </div>
            </div>

            <div className="finora-view-loan-info-grid" style={infoGridStyle}>
              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Repayment Type</span>

                <span style={infoValueStyle}>
                  {safeText(loan.repaymentType)}
                </span>
              </div>

              <div style={infoItemStyle}>
                <span style={infoLabelStyle}>Schedule Entries</span>

                <span style={infoValueStyle}>{schedule.length}</span>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* ====================================================
          REPAYMENT SCHEDULE
      ==================================================== */}

      <section style={fullWidthSectionStyle}>
        <div
          className="finora-view-loan-section-header"
          style={sectionHeaderStyle}
        >
          <div>
            <h2 style={sectionTitleStyle}>Repayment Schedule</h2>

            <p style={sectionSubtitleStyle}>
              Persisted installment schedule for this loan.
            </p>
          </div>
        </div>

        {schedule.length === 0 ? (
          <div style={scheduleEmptyStyle}>
            No repayment schedule is currently stored for this loan.
          </div>
        ) : (
          <div style={scheduleWrapperStyle}>
            <div style={scheduleHeaderStyle}>
              <div style={scheduleHeaderCellStyle}>#</div>

              <div style={scheduleHeaderCellStyle}>Due Date</div>

              <div style={scheduleHeaderCellStyle}>Principal</div>

              <div style={scheduleHeaderCellStyle}>Interest</div>

              <div style={scheduleHeaderCellStyle}>Installment</div>

              <div style={scheduleHeaderCellStyle}>Paid</div>

              <div style={scheduleHeaderCellStyle}>Status</div>

              <div style={scheduleHeaderCellStyle}>Balance</div>
            </div>

            {schedule.map((installment, index) => {
              const installmentNumber = getScheduleValue(installment, [
                "installmentNumber",
                "installment",
                "number",
                "sequence",
              ]);

              const dueDate = getScheduleValue(installment, [
                "dueDate",
                "date",
                "installmentDate",
              ]);

              const principal = getScheduleValue(installment, [
                "principal",
                "principalAmount",
              ]);

              const interest = getScheduleValue(installment, [
                "interest",
                "interestAmount",
              ]);

              const installmentAmount = getScheduleValue(installment, [
                "installmentAmount",
                "emi",
                "amount",
                "total",
              ]);

              const paidAmount = getScheduleValue(installment, ["paidAmount"]);

              const scheduleStatus = getScheduleValue(installment, ["status"]);

              const persistedBalance = getScheduleValue(installment, [
                "outstandingBalance",
                "balance",
                "outstanding",
                "remainingBalance",
              ]);

              const balance = getScheduleBalance(
                persistedBalance,
                installmentAmount,
                paidAmount,
                scheduleStatus,
              );

              const resolvedStatus = formatScheduleStatus(scheduleStatus);

              const resolvedPaidAmount = getSchedulePaidAmount(paidAmount);

              return (
                <div
                  key={String(installmentNumber ?? index)}
                  style={scheduleRowStyle}
                >
                  {/* ================================================
        INSTALLMENT NUMBER
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {safeText(
                      (installmentNumber ?? index + 1) as string | number,
                    )}
                  </div>

                  {/* ================================================
        DUE DATE
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {formatScheduleDate(dueDate)}
                  </div>

                  {/* ================================================
        PRINCIPAL
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {typeof principal === "number"
                      ? formatCurrency(principal)
                      : safeText(principal as string | number | undefined)}
                  </div>

                  {/* ================================================
        INTEREST
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {typeof interest === "number"
                      ? formatCurrency(interest)
                      : safeText(interest as string | number | undefined)}
                  </div>

                  {/* ================================================
        INSTALLMENT
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {typeof installmentAmount === "number"
                      ? formatCurrency(installmentAmount)
                      : safeText(
                          installmentAmount as string | number | undefined,
                        )}
                  </div>

                  {/* ================================================
        PAID AMOUNT
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {formatCurrency(resolvedPaidAmount)}
                  </div>

                  {/* ================================================
        STATUS
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    <span style={scheduleStatusBadgeStyle(resolvedStatus)}>
                      {resolvedStatus}
                    </span>
                  </div>

                  {/* ================================================
        EMI BALANCE
    ================================================ */}

                  <div style={scheduleCellStyle}>
                    {typeof balance === "number"
                      ? formatCurrency(balance)
                      : "--"}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ====================================================
          FOOTER
      ==================================================== */}

      <footer style={footerStyle}>
        <button type="button" onClick={onBack} style={footerBackButtonStyle}>
          ← Back to Loans Office
        </button>
      </footer>

      {/* ====================================================
          IMAGE DOCUMENT VIEWER
      ==================================================== */}

      {viewerDocument && (
        <div
          className="finora-view-loan-document-viewer-backdrop"
          style={documentViewerBackdropStyle}
          role="dialog"
          aria-modal="true"
          aria-label={getLoanDocumentDisplayTitle(viewerDocument)}
          onClick={closeDocumentViewer}
        >
          <div
            className="finora-view-loan-document-viewer"
            style={documentViewerStyle}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={documentViewerHeaderStyle}>
              <div style={documentViewerTitleStyle} title={getLoanDocumentDisplayTitle(viewerDocument)}>
                {getLoanDocumentDisplayTitle(viewerDocument)}
              </div>

              <button
                type="button"
                onClick={closeDocumentViewer}
                style={documentViewerCloseStyle}
                aria-label="Close document viewer"
              >
                {"×"}
              </button>
            </div>

            <div
              className="finora-view-loan-document-viewer-body"
              style={documentViewerBodyStyle}
            >
              {viewerDocument.type === "pdf" ? (
                <iframe
                  title={getLoanDocumentDisplayTitle(viewerDocument)}
                  src={getDocumentSource(viewerDocument)}
                  style={{
                    width: "100%",
                    height: "min(75vh, 900px)",
                    border: 0,
                    background: "white",
                  }}
                />
              ) : getDocumentSource(viewerDocument) ? (
                <img
                  src={getDocumentSource(viewerDocument)}
                  alt={getLoanDocumentDisplayTitle(viewerDocument)}
                  style={documentViewerImageStyle}
                />
              ) : (
                <div style={documentViewerPdfStyle}>
                  Document preview unavailable.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================
          RESPONSIVE CSS
      ==================================================== */}

      <style>{responsiveMediaQuery}</style>
    </div>
  );
}

// ============================================================
// END
// ============================================================


function formatPaisaruleServerTimestamp(
    value: unknown
): string {

    if (
        typeof value !== "string" ||
        !/(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(value)
    ) {
        return "Not available";
    }

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
        return "Not available";
    }

    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        calendar: "gregory",
        numberingSystem: "latn",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h12"
    }).formatToParts(date);

    const get = (type: string) =>
        parts.find(part => part.type === type)?.value ?? "";

    const day = get("day");
    const month = get("month");
    const year = get("year");
    const hour = get("hour").padStart(2,"0");
    const minute = get("minute");
    const period = get("dayPeriod").toUpperCase();
    const weekday = get("weekday").toUpperCase();

    return (
        day + "-" + month + "-" + year +
        " : " + hour + ":" + minute + " " + period +
        " : " + weekday
    );
}
