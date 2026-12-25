import { getPaisaruleVerifiedNumberingScope as getReportPrintScope } from "../business/businessContextService";
import { isNativeCustomerPlatform as isReportNativePlatform } from "../../storage/adapters/paisaruleCloudCustomerTransport.D521";
// ============================================================
// FINORA ENTERPRISE OS™
//
// REPORTS ENGINE™
//
// PDF + SHARE SERVICE
//
// RESPONSIBILITY:
//
// - Generate FINORA PDF documents
// - Download PDFs on Web / Desktop
// - Persist temporary PDFs on native Android
// - Open native share sheet
// - Allow WhatsApp sharing through Android share sheet
// - Keep report UI independent from jsPDF / Capacitor
//
// ARCHITECTURE:
//
// Report Data
//      ↓
// PDF Builder
//      ↓
// reportPdfService
//      ↓
// Web / Desktop Download
// OR
// Android Cache + Native Share
//
// IMPORTANT:
//
// - No LoanRepository access
// - No CollectionRepository access
// - No CustomerRepository access
// - No report financial calculations
// - No business aggregation
// - No hardcoded customer/loan data
//
// VERSION : 1.0
// STATUS  : Production Foundation
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import { Capacitor, registerPlugin } from "@capacitor/core";

import { Directory, Filesystem } from "@capacitor/filesystem";

import { Share } from "@capacitor/share";

import { jsPDF } from "jspdf";

// ============================================================
// TYPES
// ============================================================

export interface FinoraPdfReportOptions {
  fileName: string;

  title: string;

  subtitle?: string;

  generatedAt?: string;
}

export interface FinoraPdfShareOptions {
  title?: string;

  text?: string;

  dialogTitle?: string;
}

// ============================================================
// CONSTANTS
// ============================================================

const REPORT_FOLDER = "paisarule-reports";

// PAISARULE_R173_P1_B2
// Android Owner PDF transport only.
// Windows and working Android Share paths are unchanged.
type PaisarulePdfNativeResult = {
  success: boolean;
  cancelled?: boolean;
  submitted?: boolean;
};

type PaisarulePdfNativeBridge = {
  savePdfAs(request: {
    binding: string;
    fileName: string;
    dataBase64: string;
  }): Promise<PaisarulePdfNativeResult>;

  printPdf(request: {
    fileName: string;
    dataBase64: string;
  }): Promise<PaisarulePdfNativeResult>;
};

const paisarulePdfNative =
  registerPlugin<PaisarulePdfNativeBridge>("PaisarulePdf");

function isPaisaruleAndroidPdf(): boolean {
  return Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android";
}

function notifyPaisarulePdfFailure(
  action: "save" | "print",
): void {
  window.alert(
    action === "save"
      ? "Unable to save the PDF. Please try again."
      : (isPaisaruleAndroidPdf()
          ? "Unable to open Android Print. Please try again."
          : "Unable to open Print. Please try again."),
  );
}

// ============================================================
// FILE NAME
// ============================================================

function sanitizeFileName(value: string): string {
  const normalized = String(value || "PAISARULE_Report")
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_");

  if (normalized.toLowerCase().endsWith(".pdf")) {
    return normalized;
  }

  return `${normalized}.pdf`;
}

// ============================================================
// GENERATED DATE
// ============================================================

export function getReportGeneratedAt(): string {
  const now = new Date();

  return now.toLocaleString("en-IN", {
    day: "2-digit",

    month: "short",

    year: "numeric",

    hour: "2-digit",

    minute: "2-digit",

    hour12: true,
  });
}

// ============================================================
// CREATE BASE FINORA PDF
// ============================================================

export function createFinoraPdf(options: FinoraPdfReportOptions): jsPDF {
  const document = new jsPDF({
    orientation: "portrait",

    unit: "mm",

    format: "a4",

    compress: true,
  });

  const pageWidth = document.internal.pageSize.getWidth();

  // ==========================================================
  // BRAND
  // ==========================================================

  document.setFont("helvetica", "bold");

  document.setFontSize(11);

  document.text("PAISARULE", 15, 16);

  // ==========================================================
  // REPORT TITLE
  // ==========================================================

  document.setFontSize(18);

  document.text(options.title, 15, 27);

  // ==========================================================
  // SUBTITLE
  // ==========================================================

  if (options.subtitle) {
    document.setFont("helvetica", "normal");

    document.setFontSize(9);

    document.text(options.subtitle, 15, 34);
  }

  // ==========================================================
  // GENERATED DATE
  // ==========================================================

  document.setFont("helvetica", "normal");

  document.setFontSize(8);

  document.text(
    `Generated: ${options.generatedAt ?? getReportGeneratedAt()}`,
    pageWidth - 15,
    16,
    {
      align: "right",
    },
  );

  // ==========================================================
  // DIVIDER
  // ==========================================================

  document.setLineWidth(0.3);

  document.line(15, 39, pageWidth - 15, 39);

  return document;
}

// ============================================================
// ADD PAGE FOOTER
// ============================================================

export function addFinoraPdfFooters(document: jsPDF): void {
  const pageCount = document.getNumberOfPages();

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    document.setPage(pageNumber);

    const pageWidth = document.internal.pageSize.getWidth();

    const pageHeight = document.internal.pageSize.getHeight();

    document.setFont("helvetica", "normal");

    document.setFontSize(7);

    document.text("Generated by PAISARULE", 15, pageHeight - 8);

    document.text(
      `Page ${pageNumber} of ${pageCount}`,
      pageWidth - 15,
      pageHeight - 8,
      {
        align: "right",
      },
    );
  }
}

// ============================================================
// PDF → BASE64
// ============================================================

function getPdfBase64(document: jsPDF): string {
  const dataUri = document.output("datauristring");

  const separatorIndex = dataUri.indexOf(",");

  if (separatorIndex < 0) {
    throw new Error("Unable to convert PAISARULE report into PDF data.");
  }

  return dataUri.slice(separatorIndex + 1);
}

// ============================================================
// DOWNLOAD PDF
//
// WEB / ELECTRON RENDERER
// ============================================================

export function downloadFinoraPdf(
  document: jsPDF,

  fileName: string,
): void {
  const safeFileName = sanitizeFileName(fileName);

  // PAISARULE_R173_P1_B2
  // Android requires the system Save As document picker.
  if (isPaisaruleAndroidPdf()) {
    try {
      const dataBase64 = getPdfBase64(document);

      const scope = getReportPrintScope();

      if (
        !scope ||
        typeof scope.binding !== "string" ||
        !/^[a-f0-9]{64}$/i.test(scope.binding)
      ) {
        throw new Error("REPORT_SAVE_SCOPE_REQUIRED");
      }

      void paisarulePdfNative.savePdfAs({
        binding: scope.binding,
        fileName: safeFileName,
        dataBase64,
      }).then((result) => {
        // User cancellation must never appear as success.
        if (result.cancelled === true) {
          return;
        }

        if (result.success !== true) {
          notifyPaisarulePdfFailure("save");
        }
      }).catch(() => {
        notifyPaisarulePdfFailure("save");
      });
    } catch {
      notifyPaisarulePdfFailure("save");
    }

    return;
  }

  // Original Windows / browser behavior, unchanged.
  document.save(safeFileName);
}

// ============================================================
// WRITE NATIVE PDF
//
// Android:
// Directory.Cache is intentionally used.
//
// Capacitor Share supports sharing files from the application
// cache directory without requiring permanent public-storage
// ownership.
// ============================================================

async function writeNativePdf(
  document: jsPDF,

  fileName: string,
): Promise<string> {
  const safeFileName = sanitizeFileName(fileName);

  const base64 = getPdfBase64(document);

  const result = await Filesystem.writeFile({
    path: `${REPORT_FOLDER}/${safeFileName}`,

    data: base64,

    directory: Directory.Cache,

    recursive: true,
  });

  return result.uri;
}

// ============================================================
// SHARE PDF
//
// Native Android:
//
// Android Share Sheet opens.
// User can select:
//
// - WhatsApp
// - Gmail
// - Messages
// - Drive
// - Other installed applications
//
// This avoids hard dependency on WhatsApp being installed.
// ============================================================

// ============================================================
// FINORA_C80_B31_C2_B_WHATSAPP_DOWNLOADS
// Explicit Windows Owner Report handoff.
// PDF must be saved successfully before WhatsApp Web opens.
// Never fall back to a Save As dialog or report data mutation.
// ============================================================

export async function saveFinoraWhatsappPdfToDownloads(
  document: jsPDF,
  fileName: string,
): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    throw new Error("Windows PDF handoff is unavailable on Android.");
  }

  const bridge = (
    window as Window & {
      finoraReportWhatsappPdf?: {
        saveToDownloads: (request: {
          fileName: string;
          dataBase64: string;
        }) => Promise<
          | { success: true; fileName: string }
          | { success: false; errorCode: string }
        >;
      };
    }
  ).finoraReportWhatsappPdf;

  if (!bridge || typeof bridge.saveToDownloads !== "function") {
    throw new Error(
      "Secure Windows PDF Downloads service is unavailable.",
    );
  }

  const safeFileName = sanitizeFileName(fileName);

  const encoded = document.output("datauristring");
  const separator = encoded.indexOf(",");

  if (separator < 0) {
    throw new Error("Unable to encode the report PDF.");
  }

  const dataBase64 = encoded.slice(separator + 1);

  if (
    !dataBase64 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)
  ) {
    throw new Error("Generated PDF encoding is invalid.");
  }

  const result = await bridge.saveToDownloads({
    fileName: safeFileName,
    dataBase64,
  });

  if (!result || !result.success) {
    const code =
      result && !result.success
        ? result.errorCode
        : "UNKNOWN";

    throw new Error(
      `Unable to save PDF to Downloads [${code}].`,
    );
  }

  if (
    typeof result.fileName !== "string" ||
    !result.fileName.toLowerCase().endsWith(".pdf")
  ) {
    throw new Error("Downloads service returned an invalid PDF result.");
  }

  return result.fileName;
}
export async function shareFinoraPdf(
  document: jsPDF,

  fileName: string,

  options: FinoraPdfShareOptions = {},
): Promise<void> {
  // F8-F1-B3-D3-C: Reuse native Windows PNG Clipboard.
  if (
    isReportNativePlatform() &&
    window.location.protocol === "paisarule-app:" &&
    window.location.hostname === "app"
  ) {
    await shareWindowsReportClipboardF8(document);
    return;
  }

  // ==========================================================
  // NATIVE
  // ==========================================================

  if (Capacitor.isNativePlatform()) {
    const fileUri = await writeNativePdf(document, fileName);

    await Share.share({
      title: options.title ?? "PAISARULE Report",

      text: options.text ?? "PAISARULE Report",

      files: [fileUri],

      dialogTitle: options.dialogTitle ?? "Share PAISARULE Report",
    });

    return;
  }

  // ==========================================================
  // FINORA_C80_B27_C2_WEB_FILE_SHARE
  //
  // Supported environments: hand the actual PDF File to the
  // operating system share UI. A recipient is never selected
  // or sent to automatically by FINORA.
  //
  // Unsupported Windows/Electron: download as before.
  // ==========================================================

  // FINORA_C80_B31_C2_C_WINDOWS_WHATSAPP_HANDOFF
  // The Main process verifies the PDF and saves it without a dialog.
  // Never open WhatsApp Web if saving the PDF fails.
  const windowsBridge = (
    window as Window & {
      finoraReportWhatsappPdf?: {
        saveToDownloads: (request: {
          fileName: string;
          dataBase64: string;
        }) => Promise<
          | { success: true; fileName: string }
          | { success: false; errorCode: string }
        >;
      };
    }
  ).finoraReportWhatsappPdf;

  const electronRuntime =
    /Electron/i.test(navigator.userAgent);

  if (electronRuntime || windowsBridge) {
    await saveFinoraWhatsappPdfToDownloads(document, fileName);
    window.open("https://web.whatsapp.com/", "_blank");
    return;
  }
  // F8-F1-B3-D2: Desktop browser report image sharing.
  const desktopClipboardBrowser =
    !isReportNativePlatform() &&
    !/Android|iPhone|iPad|iPod|Mobile/i.test(
      window.navigator.userAgent
    );

  if (desktopClipboardBrowser) {
    await shareDesktopReportClipboardF8(document);
    return;
  }
  const safeFileName = sanitizeFileName(fileName);

  // F8-F1-A: Share the original PDF, never an implicit download.
  const file = new File(
    [document.output("blob")],
    safeFileName,
    { type: "application/pdf" },
  );

  if (file.size === 0) {
    throw new Error("REPORT_PDF_EMPTY");
  }

  if (
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    !navigator.canShare({ files: [file] })
  ) {
    throw new Error("REPORT_FILE_SHARE_UNAVAILABLE");
  }

  try {
    const initialScope = getReportPrintScope();

    if (
      !initialScope ||
      typeof initialScope.binding !== "string" ||
      !/^[a-f0-9]{64}$/i.test(initialScope.binding)
    ) {
      throw new Error("REPORT_SHARE_SCOPE_REQUIRED");
    }

    const initialBinding = initialScope.binding;

    const dispatch = (): Promise<void> => {
      const currentScope = getReportPrintScope();

      if (
        !currentScope ||
        currentScope.binding !== initialBinding ||
        window.document.visibilityState !== "visible"
      ) {
        return Promise.reject(
          new Error("REPORT_SHARE_SCOPE_CHANGED")
        );
      }

      return navigator.share({
        files: [file],
        title: options.title ?? "PAISARULE Report",
        text: options.text ?? "PAISARULE PDF Report",
      });
    };

    if (navigator.userActivation?.isActive === true) {
      await dispatch();
    } else {
      await new Promise<void>((resolve, reject) => {
        const doc = window.document;

        if (
          !doc.body ||
          doc.visibilityState !== "visible" ||
          typeof HTMLDialogElement === "undefined"
        ) {
          reject(new Error("REPORT_SHARE_CONFIRMATION_UNAVAILABLE"));
          return;
        }

        const dialog = doc.createElement("dialog");
        const heading = doc.createElement("h3");
        const message = doc.createElement("p");
        const actions = doc.createElement("div");
        const shareButton = doc.createElement("button");
        const cancelButton = doc.createElement("button");

        heading.textContent = "PAISARULE Report";
        message.textContent =
          "Your PDF is ready. Tap Share PDF and select WhatsApp.";

        shareButton.type = "button";
        shareButton.textContent = "SHARE PDF";

        cancelButton.type = "button";
        cancelButton.textContent = "CANCEL";

        dialog.setAttribute("aria-label", "Share PAISARULE Report");

        Object.assign(dialog.style, {
          width: "min(360px, 90vw)",
          maxWidth: "90vw",
          padding: "24px",
          borderRadius: "12px",
          border: "1px solid currentColor",
          color: "CanvasText",
          background: "Canvas",
          boxSizing: "border-box",
        });

        Object.assign(actions.style, {
          display: "flex",
          gap: "12px",
          justifyContent: "flex-end",
          flexWrap: "wrap",
        });

        for (const button of [shareButton, cancelButton]) {
          Object.assign(button.style, {
            minHeight: "44px",
            padding: "10px 16px",
            cursor: "pointer",
          });
        }

        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let scopeTimer: ReturnType<typeof setInterval> | undefined;

        const cleanup = (): void => {
          if (timer !== undefined) clearTimeout(timer);
          if (scopeTimer !== undefined) clearInterval(scopeTimer);

          window.removeEventListener("pagehide", cancel);
          doc.removeEventListener("visibilitychange", visibilityChanged);

          if (dialog.open) dialog.close();
          dialog.remove();
        };

        const finish = (error?: unknown): void => {
          if (settled) return;
          settled = true;
          cleanup();

          if (error !== undefined) reject(error);
          else resolve();
        };

        const cancel = (): void => {
          finish();
        };

        const visibilityChanged = (): void => {
          if (doc.visibilityState !== "visible") cancel();
        };

        cancelButton.addEventListener("click", cancel);

        dialog.addEventListener("cancel", event => {
          event.preventDefault();
          cancel();
        });

        shareButton.addEventListener("click", () => {
          if (settled) return;

          if (navigator.userActivation?.isActive === false) {
            finish(new Error("REPORT_SHARE_ACTIVATION_REQUIRED"));
            return;
          }

          settled = true;
          cleanup();

          // No await before navigator.share:
          // preserve this fresh trusted click.
          try {
            dispatch().then(resolve, reject);
          } catch (error) {
            reject(error);
          }
        });

        actions.append(shareButton, cancelButton);
        dialog.append(heading, message, actions);
        doc.body.append(dialog);

        window.addEventListener("pagehide", cancel);
        doc.addEventListener("visibilitychange", visibilityChanged);

        timer = setTimeout(cancel, 60000);

        scopeTimer = setInterval(() => {
          try {
            if (getReportPrintScope()?.binding !== initialBinding) {
              cancel();
            }
          } catch {
            cancel();
          }
        }, 1000);

        try {
          dialog.showModal();
        } catch (error) {
          finish(error);
        }
      });
    }
  } catch (shareError) {
    if (
      typeof shareError === "object" &&
      shareError !== null &&
      "name" in shareError &&
      shareError.name === "AbortError"
    ) {
      return;
    }

    throw new Error("REPORT_FILE_SHARE_FAILED");
  }
}

// ============================================================
// FINALIZE + DOWNLOAD
// ============================================================

export function finalizeAndDownloadFinoraPdf(
  document: jsPDF,

  fileName: string,
): void {
  addFinoraPdfFooters(document);

  downloadFinoraPdf(document, fileName);
}

// ============================================================
// FINALIZE + SHARE
// ============================================================

export async function finalizeAndShareFinoraPdf(
  document: jsPDF,

  fileName: string,

  options: FinoraPdfShareOptions = {},
): Promise<void> {
  addFinoraPdfFooters(document);

  await shareFinoraPdf(document, fileName, options);
}

// ============================================================
// PRINT PDF
// ============================================================


type WindowsReportPrintRequest = {
  binding: string;
  fileName: string;
  dataBase64: string;
};

type WindowsReportPrintBridge = {
  printPdf(
    request: WindowsReportPrintRequest
  ): Promise<PaisarulePdfNativeResult>;
};

let nativeReportPrintPending = false;

async function dispatchWindowsReportPrint(
  document: jsPDF,
): Promise<void> {
  const scope = getReportPrintScope();

  if (
    !scope ||
    typeof scope.binding !== "string" ||
    !/^[a-f0-9]{64}$/i.test(scope.binding)
  ) {
    throw new Error("REPORT_PRINT_SCOPE_REQUIRED");
  }

  const bridge = (
    window as unknown as {
      paisaruleNativeReportPrint?: WindowsReportPrintBridge;
    }
  ).paisaruleNativeReportPrint;

  if (!bridge || typeof bridge.printPdf !== "function") {
    throw new Error("REPORT_PRINT_BRIDGE_REQUIRED");
  }

  const dataBase64 = getPdfBase64(document);

  const result = await bridge.printPdf({
    binding: scope.binding,
    fileName: "PAISARULE_Report.pdf",
    dataBase64,
  });

  if (
    result?.cancelled === true &&
    result.submitted !== true
  ) {
    return;
  }

  if (
    result?.success !== true ||
    result.submitted !== true
  ) {
    throw new Error("REPORT_PRINT_NOT_SUBMITTED");
  }
}

async function printMobileBrowserReportF8(
  report: jsPDF,
  binding: string,
): Promise<void> {
  const host = window.document;
  const id = "paisarule-mobile-print-f8";

  if (host.getElementById(id)) {
    throw new Error("REPORT_PRINT_ALREADY_PENDING");
  }

  const authorized = (): boolean =>
    getReportPrintScope()?.binding === binding &&
    host.visibilityState === "visible";

  if (!authorized()) {
    throw new Error("REPORT_PRINT_SCOPE_REQUIRED");
  }

  const bytes = new Uint8Array(
    report.output("arraybuffer"),
  );

  if (
    bytes.byteLength === 0 ||
    bytes.byteLength > 16 * 1024 * 1024
  ) {
    bytes.fill(0);
    throw new Error("REPORT_PRINT_SIZE_INVALID");
  }

  const panel = host.createElement("div");
  panel.id = id;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;" +
    "background:white;color:#111;overflow:auto;padding:12px;";

  const controls = host.createElement("div");
  controls.className = "paisarule-print-controls-f8";

  const message = host.createElement("p");
  message.textContent = "Preparing report for printing...";

  const printButton = host.createElement("button");
  printButton.type = "button";
  printButton.textContent = "PRINT REPORT";
  printButton.disabled = true;

  const closeButton = host.createElement("button");
  closeButton.type = "button";
  closeButton.textContent = "CLOSE";

  for (const button of [printButton, closeButton]) {
    button.style.cssText =
      "padding:12px;margin:6px;border:1px solid #555;" +
      "border-radius:6px;background:#fff;color:#111;";
  }

  const pages = host.createElement("div");
  const style = host.createElement("style");

  style.textContent = `
    @media print {
      @page { margin: 0; }
      body > :not(#paisarule-mobile-print-f8) {
        display: none !important;
      }
      #paisarule-mobile-print-f8 {
        position: static !important;
        overflow: visible !important;
        padding: 0 !important;
        margin: 0 !important;
      }
      .paisarule-print-controls-f8 {
        display: none !important;
      }
      .paisarule-print-page-f8 {
        break-after: page;
        page-break-after: always;
        break-inside: avoid;
      }
      .paisarule-print-page-f8:last-child {
        break-after: auto;
        page-break-after: auto;
      }
    }
  `;

  controls.append(message, printButton, closeButton);
  panel.append(controls, pages, style);

  let closed = false;
  let timer = 0;
  let expiry = 0;
  let destroyPdf: (() => Promise<void>) | undefined;

  const canvases: HTMLCanvasElement[] = [];

  const cleanup = (): void => {
    if (closed) return;
    closed = true;

    window.clearInterval(timer);
    window.clearTimeout(expiry);

    window.removeEventListener("pagehide", cleanup);
    host.removeEventListener(
      "visibilitychange",
      checkScope,
    );

    printButton.onclick = null;
    closeButton.onclick = null;

    for (const canvas of canvases) {
      canvas.width = 0;
      canvas.height = 0;
    }

    panel.remove();
    if (bytes.byteLength) bytes.fill(0);

    if (destroyPdf) {
      void destroyPdf().catch(() => undefined);
    }
  };

  const checkScope = (): void => {
    if (!authorized()) cleanup();
  };

  closeButton.onclick = cleanup;

  host.body.appendChild(panel);

  window.addEventListener("pagehide", cleanup);
  host.addEventListener(
    "visibilitychange",
    checkScope,
  );

  timer = window.setInterval(checkScope, 500);
  expiry = window.setTimeout(cleanup, 120000);

  try {
    const pdfjs = await import("pdfjs-dist");

    const worker = await import(
      "pdfjs-dist/build/pdf.worker.min.mjs?url"
    );

    if (closed || !authorized()) {
      throw new Error("REPORT_PRINT_SCOPE_CHANGED");
    }

    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

    const task = pdfjs.getDocument({
      data: bytes,
    });

    destroyPdf = () => task.destroy();

    const pdf = await task.promise;

    if (
      !Number.isInteger(pdf.numPages) ||
      pdf.numPages < 1 ||
      pdf.numPages > 100
    ) {
      throw new Error("REPORT_PRINT_PAGE_LIMIT");
    }

    let totalPixels = 0;

    for (let number = 1; number <= pdf.numPages; number++) {
      if (closed || !authorized()) {
        throw new Error("REPORT_PRINT_SCOPE_CHANGED");
      }

      const page = await pdf.getPage(number);

      if (closed || !authorized()) {
        throw new Error("REPORT_PRINT_SCOPE_CHANGED");
      }

      const viewport = page.getViewport({ scale: 1.5 });

      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);

      totalPixels += width * height;

      if (
        !Number.isSafeInteger(totalPixels) ||
        width < 1 ||
        height < 1 ||
        width > 8192 ||
        height > 8192 ||
        totalPixels > 32000000
      ) {
        throw new Error("REPORT_PRINT_RENDER_LIMIT");
      }

      const canvas = host.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      canvases.push(canvas);

      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("REPORT_PRINT_CANVAS_REQUIRED");
      }

      await page.render({
        canvas,
        canvasContext: context,
        viewport,
        background: "#ffffff",
      }).promise;

      if (closed || !authorized()) {
        throw new Error("REPORT_PRINT_SCOPE_CHANGED");
      }

      const wrapper = host.createElement("div");
      wrapper.className = "paisarule-print-page-f8";

      canvas.style.cssText =
        "display:block;width:100%;height:auto;";

      wrapper.appendChild(canvas);
      pages.appendChild(wrapper);

      page.cleanup();
    }

    if (closed || !authorized()) {
      throw new Error("REPORT_PRINT_SCOPE_CHANGED");
    }

    message.textContent =
      "Report ready. Tap PRINT REPORT. " +
      "If your browser does not open printing, " +
      "use its menu to print or use the Android app.";

    printButton.disabled = false;

    printButton.onclick = () => {
      if (closed || !authorized()) {
        cleanup();
        return;
      }

      try {
        window.print();
      } catch {
        message.textContent =
          "Browser printing is unavailable. " +
          "Use the browser print menu or Android app.";
      }
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

export async function printFinoraPdf(
  document: jsPDF,
): Promise<void> {
  const windowsNative =
    isReportNativePlatform() &&
    window.location.protocol === "paisarule-app:" &&
    window.location.hostname === "app";

  const androidNative = isPaisaruleAndroidPdf();

  if (windowsNative || androidNative) {
    // F8-E1: Keep the print lock until native completion.
    if (nativeReportPrintPending) {
      return;
    }

    nativeReportPrintPending = true;

    try {
      if (windowsNative) {
        await dispatchWindowsReportPrint(document);
        return;
      }

      const scope = getReportPrintScope();

      if (
        !scope ||
        typeof scope.binding !== "string" ||
        !/^[a-f0-9]{64}$/i.test(scope.binding)
      ) {
        throw new Error("REPORT_PRINT_SCOPE_REQUIRED");
      }

      const request = {
        binding: scope.binding,
        fileName: "PAISARULE_Report.pdf",
        dataBase64: getPdfBase64(document),
      };

      const result =
        await paisarulePdfNative.printPdf(request);

      if (
        result?.cancelled === true &&
        result.submitted !== true
      ) {
        return;
      }

      if (
        result?.success !== true ||
        result.submitted !== true
      ) {
        throw new Error("REPORT_PRINT_NOT_SUBMITTED");
      }
    } catch {
      notifyPaisarulePdfFailure("print");
    } finally {
      nativeReportPrintPending = false;
    }

    return;
  }

  // F8-E3-B: Request PDF printing on mobile browsers only.
  // Browser PDF viewers may decline automatic print actions.
  const mobileBrowser =
    !isReportNativePlatform() &&
    /Android|iPhone|iPad|iPod/i.test(window.navigator.userAgent);

  if (mobileBrowser) {
    const scope = getReportPrintScope();

    if (
      !scope ||
      typeof scope.binding !== "string" ||
      !/^[a-f0-9]{64}$/i.test(scope.binding)
    ) {
      throw new Error("REPORT_PRINT_SCOPE_REQUIRED");
    }

    await printMobileBrowserReportF8(
      document,
      scope.binding,
    );
    return;
  }

  // Original Windows / browser behavior, unchanged.
  const blobUrl = document.output("bloburl");

  const printWindow = window.open(String(blobUrl), "_blank");

  if (!printWindow) {
    throw new Error("Unable to open the PAISARULE report print window.");
  }
}

// ============================================================
// END
// ============================================================

async function shareDesktopReportClipboardF8(
  pdf: jsPDF,
): Promise<void> {
  const scope = getReportPrintScope();

  if (
    !scope ||
    typeof scope.binding !== "string" ||
    !/^[a-f0-9]{64}$/i.test(scope.binding)
  ) {
    throw new Error("REPORT_CLIPBOARD_SCOPE_REQUIRED");
  }

  const binding = scope.binding;

  const isCurrent = (): boolean => {
    try {
      return getReportPrintScope()?.binding === binding;
    } catch {
      return false;
    }
  };

  if (
    !window.isSecureContext ||
    typeof navigator.clipboard?.write !== "function" ||
    typeof ClipboardItem !== "function"
  ) {
    throw new Error("REPORT_CLIPBOARD_UNAVAILABLE");
  }

  const bytes = new Uint8Array(
    pdf.output("arraybuffer")
  );

  let image: Blob | undefined;

  try {
    const renderer = await import(
      "./reportPdfClipboardRenderer.F8"
    );

    image = await renderer.renderReportPdfClipboardPng(
      bytes,
      isCurrent,
    );
  } finally {
    bytes.fill(0);
  }

  if (!isCurrent()) {
    throw new Error("REPORT_CLIPBOARD_SCOPE_CHANGED");
  }

  const doc = window.document;

  await new Promise<void>((resolve, reject) => {
    const dialog = doc.createElement("dialog");
    const heading = doc.createElement("h3");
    const message = doc.createElement("p");
    const actions = doc.createElement("div");
    const copy = doc.createElement("button");
    const cancel = doc.createElement("button");

    heading.textContent = "Report ready to share";

    message.textContent =
      "Copy the complete report image, then paste it " +
      "into your WhatsApp conversation using Ctrl+V.";

    copy.textContent = "COPY REPORT & OPEN WHATSAPP";
    cancel.textContent = "CANCEL";

    copy.type = "button";
    cancel.type = "button";

    Object.assign(dialog.style, {
      maxWidth: "420px",
      width: "calc(100% - 40px)",
      border: "1px solid #cbd5e1",
      borderRadius: "12px",
      padding: "24px",
      background: "#ffffff",
      color: "#172033",
    });

    Object.assign(actions.style, {
      display: "flex",
      gap: "12px",
      flexWrap: "wrap",
    });

    Object.assign(copy.style, {
      padding: "12px",
      borderRadius: "8px",
      background: "#166534",
      color: "#ffffff",
      cursor: "pointer",
    });

    Object.assign(cancel.style, {
      padding: "12px",
      borderRadius: "8px",
      cursor: "pointer",
    });

    actions.append(copy, cancel);
    dialog.append(heading, message, actions);

    let settled = false;
    let copying = false;
    let expiry: number | undefined;
    let monitor: number | undefined;
    let whatsapp: Window | null = null;

    const cleanup = (): void => {
      if (expiry !== undefined) {
        window.clearTimeout(expiry);
      }

      if (monitor !== undefined) {
        window.clearInterval(monitor);
      }

      window.removeEventListener("pagehide", onPageHide);

      doc.removeEventListener(
        "visibilitychange",
        onVisibility,
      );

      copy.removeEventListener("click", onCopy);
      cancel.removeEventListener("click", onCancel);
      dialog.removeEventListener("cancel", onDialogCancel);

      if (dialog.open) dialog.close();

      dialog.remove();
      image = undefined;
    };

    const finish = (error?: unknown): void => {
      if (settled) return;

      settled = true;
      cleanup();

      if (error !== undefined) {
        reject(error);
      } else {
        resolve();
      }
    };

    const closeWhatsApp = (): void => {
      try {
        whatsapp?.close();
      } catch {
        // The browser may already have closed the window.
      }

      whatsapp = null;
    };

    const onCancel = (): void => {
      if (copying) return;
      finish();
    };

    const onDialogCancel = (event: Event): void => {
      event.preventDefault();
      onCancel();
    };

    const onPageHide = (): void => {
      closeWhatsApp();
      finish();
    };

    const onVisibility = (): void => {
      if (
        !copying &&
        doc.visibilityState === "hidden"
      ) {
        finish();
      }
    };

    const onCopy = (): void => {
      if (settled || copying) return;

      if (!isCurrent() || !image) {
        finish(new Error("REPORT_CLIPBOARD_SCOPE_CHANGED"));
        return;
      }

      copying = true;
      copy.disabled = true;
      cancel.disabled = true;

      copy.textContent = "COPYING REPORT...";

      try {
        const item = new ClipboardItem({
          "image/png": image,
        });

        // Clipboard dispatch must occur on the fresh click.
        const pending = navigator.clipboard.write([item]);

        // Reserve the tab during the same user activation.
        // Do not navigate to WhatsApp before successful copy.
        whatsapp = window.open("about:blank", "_blank");

        if (whatsapp) {
          whatsapp.opener = null;
        }

        void pending.then(() => {
          if (settled) {
            closeWhatsApp();
            return;
          }

          if (!isCurrent()) {
            closeWhatsApp();

            finish(
              new Error("REPORT_CLIPBOARD_SCOPE_CHANGED")
            );

            return;
          }

          if (whatsapp && !whatsapp.closed) {
            whatsapp.location.href =
              "https://web.whatsapp.com/";

            finish();
            return;
          }

          // Copy succeeded, but the popup was blocked.
          // Offer a new explicit click rather than recopying.
          copying = false;
          copy.disabled = false;
          cancel.disabled = false;

          message.textContent =
            "Report copied. Open WhatsApp and press Ctrl+V.";

          copy.textContent = "OPEN WHATSAPP";

          copy.removeEventListener("click", onCopy);

          copy.addEventListener("click", () => {
            if (!isCurrent()) {
              finish(
                new Error("REPORT_CLIPBOARD_SCOPE_CHANGED")
              );

              return;
            }

            try {
              const retryPopup = window.open(
                "about:blank",
                "_blank",
              );

              if (!retryPopup) {
                finish(
                  new Error(
                    "REPORT_COPIED_WHATSAPP_POPUP_BLOCKED"
                  )
                );
                return;
              }

              retryPopup.opener = null;

              if (!isCurrent()) {
                retryPopup.close();

                finish(
                  new Error("REPORT_CLIPBOARD_SCOPE_CHANGED")
                );
                return;
              }

              try {
                retryPopup.location.href =
                  "https://web.whatsapp.com/";
              } catch (error) {
                retryPopup.close();
                throw error;
              }

              finish();
            } catch (error) {
              finish(error);
            }
          }, { once: true });

        }).catch(error => {
          closeWhatsApp();
          finish(error);
        });

      } catch (error) {
        closeWhatsApp();
        finish(error);
      }
    };

    try {
      copy.addEventListener("click", onCopy);
      cancel.addEventListener("click", onCancel);

      dialog.addEventListener(
        "cancel",
        onDialogCancel,
      );

      window.addEventListener("pagehide", onPageHide);

      doc.addEventListener(
        "visibilitychange",
        onVisibility,
      );

      expiry = window.setTimeout(() => {
        closeWhatsApp();
        finish();
      }, 60000);

      monitor = window.setInterval(() => {
        if (!isCurrent()) {
          closeWhatsApp();
          finish();
        }
      }, 500);

      doc.body.append(dialog);
      dialog.showModal();

    } catch (error) {
      closeWhatsApp();
      finish(error);
    }
  });
}
let windowsReportClipboardPendingF8 = false;

async function shareWindowsReportClipboardF8(
  pdf: jsPDF,
): Promise<void> {
  if (windowsReportClipboardPendingF8) {
    return;
  }

  if (
    !isReportNativePlatform() ||
    window.location.protocol !== "paisarule-app:" ||
    window.location.hostname !== "app"
  ) {
    throw new Error("REPORT_CLIPBOARD_NATIVE_REQUIRED");
  }

  const scope = getReportPrintScope();

  if (
    !scope ||
    typeof scope.binding !== "string" ||
    !/^[a-f0-9]{64}$/i.test(scope.binding)
  ) {
    throw new Error("REPORT_CLIPBOARD_SCOPE_REQUIRED");
  }

  const binding = scope.binding;

  const isCurrent = (): boolean => {
    try {
      return getReportPrintScope()?.binding === binding;
    } catch {
      return false;
    }
  };

  const nativeWindow = window as unknown as {
    paisaruleNativeReportClipboard?: {
      copyPng(dataUrl: { binding: string; dataUrl: string }): Promise<{
        ok: boolean;
        opened?: boolean;
        copied?: boolean;
        errorCode?: string;
        error?: string;
      }>;
    };
  };

  const bridge = nativeWindow.paisaruleNativeReportClipboard;

  if (typeof bridge?.copyPng !== "function") {
    throw new Error("REPORT_CLIPBOARD_BRIDGE_REQUIRED");
  }

  windowsReportClipboardPendingF8 = true;

  let bytes: Uint8Array | undefined;

  try {
    bytes = new Uint8Array(
      pdf.output("arraybuffer")
    );

    const renderer = await import(
      "./reportPdfClipboardRenderer.F8"
    );

    const png = await renderer.renderReportPdfClipboardPng(
      bytes,
      isCurrent,
    );

    if (
      !isCurrent() ||
      png.type !== "image/png" ||
      png.size === 0
    ) {
      throw new Error("REPORT_CLIPBOARD_INVALID_IMAGE");
    }

    const dataUrl = await new Promise<string>(
      (resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => {
          if (
            typeof reader.result !== "string" ||
            !reader.result.startsWith(
              "data:image/png;base64,"
            )
          ) {
            reject(
              new Error("REPORT_CLIPBOARD_INVALID_IMAGE")
            );
            return;
          }

          resolve(reader.result);
        };

        reader.onerror = () => {
          reject(
            new Error("REPORT_CLIPBOARD_IMAGE_READ_FAILED")
          );
        };

        reader.onabort = () => {
          reject(
            new Error("REPORT_CLIPBOARD_IMAGE_READ_ABORTED")
          );
        };

        reader.readAsDataURL(png);
      }
    );

    if (!isCurrent()) {
      throw new Error("REPORT_CLIPBOARD_SCOPE_CHANGED");
    }

    const result = await bridge.copyPng({ binding: binding, dataUrl: dataUrl });

    if (result?.ok !== true) {
      throw new Error(
        result?.copied === true
          ? "REPORT_COPIED_WHATSAPP_OPEN_FAILED"
          : "REPORT_NATIVE_CLIPBOARD_FAILED"
      );
    }

    if (!isCurrent()) {
      throw new Error("REPORT_CLIPBOARD_SCOPE_CHANGED");
    }

    if (result?.opened !== true) {
      throw new Error("REPORT_WHATSAPP_OPEN_FAILED");
    }

  } finally {
    bytes?.fill(0);
    windowsReportClipboardPendingF8 = false;
  }
}