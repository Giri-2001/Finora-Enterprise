/**
 * PAISARULE F8-F1-B3-C
 * Render complete PDF reports into an in-memory PNG.
 * No downloads, persistence, network PDF fetches or partial output.
 */

const MAX_PDF_BYTES = 16 * 1024 * 1024;
const MAX_PAGES = 100;
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_PIXELS = 32000000;
const RENDER_SCALE = 2;
const PAGE_GAP = 16;

export interface ReportClipboardPageSize {
  width: number;
  height: number;
}

export interface ReportClipboardLayout {
  width: number;
  height: number;
  pages: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
}

export function planReportClipboardLayout(
  sizes: readonly ReportClipboardPageSize[],
): ReportClipboardLayout {
  if (sizes.length === 0 || sizes.length > MAX_PAGES) {
    throw new Error("REPORT_CLIPBOARD_PAGE_LIMIT");
  }

  const normalized = sizes.map(size => {
    if (
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width <= 0 ||
      size.height <= 0
    ) {
      throw new Error("REPORT_CLIPBOARD_INVALID_PAGE");
    }

    return {
      width: Math.ceil(size.width),
      height: Math.ceil(size.height),
    };
  });

  const width = Math.max(
    ...normalized.map(page => page.width),
  );

  const height =
    normalized.reduce((sum, page) => sum + page.height, 0) +
    PAGE_GAP * (normalized.length - 1);

  if (
    width > MAX_CANVAS_SIDE ||
    height > MAX_CANVAS_SIDE ||
    width * height > MAX_CANVAS_PIXELS
  ) {
    throw new Error("REPORT_CLIPBOARD_IMAGE_LIMIT");
  }

  let y = 0;

  const pages = normalized.map(page => {
    const position = {
      x: Math.floor((width - page.width) / 2),
      y,
      width: page.width,
      height: page.height,
    };

    y += page.height + PAGE_GAP;

    return position;
  });

  return { width, height, pages };
}

export async function renderReportPdfClipboardPng(
  pdfBytes: Uint8Array,
  isCurrent: () => boolean,
): Promise<Blob> {
  const assertCurrent = (): void => {
    if (!isCurrent()) {
      throw new Error("REPORT_CLIPBOARD_SCOPE_CHANGED");
    }
  };

  assertCurrent();

  if (
    !(pdfBytes instanceof Uint8Array) ||
    pdfBytes.byteLength < 5 ||
    pdfBytes.byteLength > MAX_PDF_BYTES
  ) {
    throw new Error("REPORT_CLIPBOARD_INVALID_PDF");
  }

  if (
    pdfBytes[0] !== 37 ||
    pdfBytes[1] !== 80 ||
    pdfBytes[2] !== 68 ||
    pdfBytes[3] !== 70 ||
    pdfBytes[4] !== 45
  ) {
    throw new Error("REPORT_CLIPBOARD_INVALID_PDF");
  }

  const pdfjs = await import("pdfjs-dist");

  const worker = await import(
    "pdfjs-dist/build/pdf.worker.mjs?url"
  );

  assertCurrent();

  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  // PDF.js may transfer ownership of this buffer.
  // Never transfer or mutate the caller's original PDF bytes.
  const ownedBytes = new Uint8Array(pdfBytes);

  const task = pdfjs.getDocument({
    data: ownedBytes,
    useSystemFonts: true,
    stopAtErrors: true,
  });

  let combined: HTMLCanvasElement | undefined;
  let pageCanvas: HTMLCanvasElement | undefined;

  try {
    const pdf = await task.promise;

    assertCurrent();

    if (pdf.numPages < 1 || pdf.numPages > MAX_PAGES) {
      throw new Error("REPORT_CLIPBOARD_PAGE_LIMIT");
    }

    const sizes: ReportClipboardPageSize[] = [];

    for (let index = 1; index <= pdf.numPages; index++) {
      assertCurrent();

      const page = await pdf.getPage(index);

      assertCurrent();

      const viewport = page.getViewport({
        scale: RENDER_SCALE,
      });

      sizes.push({
        width: viewport.width,
        height: viewport.height,
      });
    }

    const layout = planReportClipboardLayout(sizes);

    combined = window.document.createElement("canvas");
    combined.width = layout.width;
    combined.height = layout.height;

    const combinedContext = combined.getContext("2d", {
      alpha: false,
    });

    if (!combinedContext) {
      throw new Error("REPORT_CLIPBOARD_CANVAS_UNAVAILABLE");
    }

    combinedContext.fillStyle = "#ffffff";

    combinedContext.fillRect(
      0,
      0,
      layout.width,
      layout.height,
    );

    pageCanvas = window.document.createElement("canvas");

    for (let index = 1; index <= pdf.numPages; index++) {
      assertCurrent();

      const page = await pdf.getPage(index);
      const position = layout.pages[index - 1];

      assertCurrent();

      const viewport = page.getViewport({
        scale: RENDER_SCALE,
      });

      pageCanvas.width = position.width;
      pageCanvas.height = position.height;

      const context = pageCanvas.getContext("2d", {
        alpha: false,
      });

      if (!context) {
        throw new Error("REPORT_CLIPBOARD_CANVAS_UNAVAILABLE");
      }

      context.fillStyle = "#ffffff";

      context.fillRect(
        0,
        0,
        position.width,
        position.height,
      );

      await page.render({
        canvas: pageCanvas,
        canvasContext: context,
        viewport,
        background: "#ffffff",
      }).promise;

      assertCurrent();

      combinedContext.drawImage(
        pageCanvas,
        position.x,
        position.y,
      );

      page.cleanup();
    }

    assertCurrent();

    const completedCanvas = combined;

    const png = await new Promise<Blob>((resolve, reject) => {
      completedCanvas.toBlob(blob => {
        if (
          !blob ||
          blob.size === 0 ||
          blob.type !== "image/png"
        ) {
          reject(new Error("REPORT_CLIPBOARD_PNG_FAILED"));
          return;
        }

        resolve(blob);
      }, "image/png");
    });

    assertCurrent();

    return png;
  } finally {
    if (pageCanvas) {
      pageCanvas.width = 0;
      pageCanvas.height = 0;
    }

    if (combined) {
      combined.width = 0;
      combined.height = 0;
    }

    try {
      await task.destroy();
    } finally {
      // The worker may already have detached the buffer.
      if (ownedBytes.byteLength > 0) {
        ownedBytes.fill(0);
      }
    }
  }
}