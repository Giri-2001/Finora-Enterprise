import {
    classifyReminderDate
} from "./remindersOverduesDate.D521";

// PAISARULE T6-R7-J2-A
// Read-only A4 reminders report.
// All financial values originate from the verified report.

import { jsPDF } from "jspdf";

import officialLogoUrl from
    "../../app/assets/paisarule_official_brand.png";

import {
    getPaisaruleVerifiedNumberingScope
} from "../business/businessContextService";

import {
    loadFinoraServerSettingsIdentity
} from "../business/finoraServerSettingsIdentity";

import {
    addFinoraPdfFooters,
    downloadFinoraPdf,
    printFinoraPdf,
    shareFinoraPdf
} from "./reportPdfService";

import {
    loadRemindersOverduesReport
} from "./remindersOverduesDataService.D521";

import type {
    RemindersOverduesReport,
    RemindersOverduesRow
} from "./remindersOverduesDataService.D521";

const FILE_NAME = "PAISARULE_Reminders_Overdues.pdf";

const MARGIN = 10;
const TABLE_TOP = 54;
const FONT_SIZE = 8;
const LINE_HEIGHT = 3.6;
const CELL_PAD = 1.5;

const WIDTHS = [5, 23, 15, 10, 14, 12, 21];

const HEADERS = [
    "S.No",
    "Customer Name / Mobile",
    "Loan Number",
    "EMI Number",
    "Due Amount",
    "Late Fee",
    "Status"
];

const COLORS: Record<
    RemindersOverduesRow["tone"],
    [number, number, number]
> = {
    green: [220, 252, 231],
    yellow: [254, 249, 195],
    orange: [255, 237, 213],
    red: [254, 226, 226]
};

const money = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});

interface PdfIdentity {
    readonly businessName: string;
    readonly branchName: string;
}

type PdfAction = "download" | "print" | "share";

function scopeKey(): string {
    const scope = getPaisaruleVerifiedNumberingScope();

    if (
        !scope ||
        !scope.ownerId ||
        !scope.businessId ||
        !scope.branchId ||
        !scope.binding
    ) {
        throw new Error("REMINDER_PDF_SCOPE_REQUIRED");
    }

    return JSON.stringify([
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        scope.binding,
        scope.revision
    ]);
}

function assertScope(
    expected: string,
    signal?: AbortSignal
): void {
    if (signal?.aborted || scopeKey() !== expected) {
        throw new Error("REMINDER_PDF_SCOPE_CHANGED");
    }
}

function wrappedText(
    document: jsPDF,
    value: string,
    width: number
): string[] {
    if (typeof value !== "string" || !value.trim()) {
        throw new Error("REMINDER_PDF_TEXT_REQUIRED");
    }

    const lines: string[] = document.splitTextToSize(
        value,
        width
    );

    if (
        lines.length === 0 ||
        lines.some(
            line => document.getTextWidth(line) > width + 0.05
        )
    ) {
        throw new Error("REMINDER_PDF_TEXT_OVERFLOW");
    }

    return lines;
}

function formatAmount(value: number): string {
    if (!Number.isFinite(value) || value < 0) {
        throw new Error("REMINDER_PDF_AMOUNT_INVALID");
    }

    return money.format(value).replace(/\.00$/, "");
}

function pageWidth(document: jsPDF): number {
    return document.internal.pageSize.getWidth();
}

function usableBottom(document: jsPDF): number {
    return document.internal.pageSize.getHeight() - 18;
}

export function reminderPdfColumnWidths(
    document: jsPDF
): number[] {
    const available = pageWidth(document) - MARGIN * 2;

    if (Math.abs(available - 190) > 0.1) {
        throw new Error("REMINDER_PDF_A4_REQUIRED");
    }

    return WIDTHS.map(percent => available * percent / 100);
}

function drawIdentity(
    document: jsPDF,
    identity: PdfIdentity
): void {
    const right = pageWidth(document) - MARGIN;

    document.setFont("helvetica", "bold");
    document.setFontSize(11);
    document.setTextColor(22, 35, 52);
    document.text("PAISARULE", MARGIN, 16);

    document.setFontSize(10);

    const title = wrappedText(
        document,
        "Reminders & Overdues",
        70
    );

    document.text(title, MARGIN, 24);

    const rightName = (
        value: string,
        y: number,
        fontSize: number
    ): void => {
        document.setFontSize(fontSize);

        let visible = value;

        while (
            visible.length > 1 &&
            document.getTextWidth(visible) > 68
        ) {
            visible = visible.slice(0, -1);
        }

        if (visible !== value) {
            visible = visible.slice(0, -3) + "...";
        }

        document.text(visible, right, y, {
            align: "right"
        });
    };

    rightName(identity.businessName, 16, 10);

    document.setFont("helvetica", "normal");
    document.setTextColor(92, 101, 113);

    rightName(identity.branchName, 24, 9);

    document.setTextColor(35);
    document.setFontSize(8);

    document.text(
        "Upcoming EMI Reminders & Outstanding Installment Tracking",
        pageWidth(document) / 2,
        40,
        { align: "center" }
    );

    document.setDrawColor(150);
    document.setLineWidth(0.2);

    document.line(
        MARGIN,
        43,
        right,
        43
    );
}

function drawCells(
    document: jsPDF,
    values: readonly string[],
    y: number,
    fill: [number, number, number],
    isHeader: boolean
): number {
    if (values.length !== 7) {
        throw new Error("REMINDER_PDF_COLUMN_COUNT");
    }

    const widths = reminderPdfColumnWidths(document);

    document.setFont(
        "helvetica",
        isHeader ? "bold" : "normal"
    );

    document.setFontSize(FONT_SIZE);

    const cells = values.map((value, index) =>
        wrappedText(
            document,
            value,
            widths[index] - CELL_PAD * 2
        )
    );

    const height = Math.max(
        9,
        Math.max(...cells.map(lines => lines.length)) *
            LINE_HEIGHT + 4
    );

    if (height > usableBottom(document) - TABLE_TOP - 16) {
        throw new Error("REMINDER_PDF_ROW_TOO_TALL");
    }

    if (y + height > usableBottom(document)) {
        return -height;
    }

    let x = MARGIN;

    document.setFillColor(...fill);
    document.setDrawColor(175, 185, 195);
    document.setLineWidth(0.15);

    document.rect(
        MARGIN,
        y,
        pageWidth(document) - MARGIN * 2,
        height,
        "FD"
    );

    document.setTextColor(15, 23, 42);

    cells.forEach((lines, index) => {
        const centered =
            isHeader || index === 0 || index === 3;

        const rightAligned =
            !isHeader && (index === 4 || index === 5);

        const align =
            centered ? "center" :
            rightAligned ? "right" : "left";

        const textX =
            centered ? x + widths[index] / 2 :
            rightAligned ? x + widths[index] - CELL_PAD :
            x + CELL_PAD;

        const textY =
            y + (height - lines.length * LINE_HEIGHT) / 2 + 2.8;

        lines.forEach((line, lineIndex) => {
            document.text(
                line,
                textX,
                textY + lineIndex * LINE_HEIGHT,
                { align }
            );
        });

        x += widths[index];

        if (index < widths.length - 1) {
            document.line(x, y, x, y + height);
        }
    });

    return y + height;
}

export function drawRemindersPdfTable(
    document: jsPDF,
    report: RemindersOverduesReport
): void {
    const drawHeader = (y: number): number => {
        const next = drawCells(
            document,
            HEADERS,
            y,
            [226, 232, 240],
            true
        );

        if (next < 0) {
            throw new Error("REMINDER_PDF_HEADER_OVERFLOW");
        }

        return next;
    };

    let y = drawHeader(TABLE_TOP);

    if (report.rows.length === 0) {
        document.setFont("helvetica", "normal");
        document.setFontSize(9);

        document.text(
            "No upcoming or overdue installments.",
            pageWidth(document) / 2,
            y + 10,
            { align: "center" }
        );

        return;
    }

    for (const row of report.rows) {
        const classification = classifyReminderDate(
            row.dueDate,
            report.businessDate
        );

        if (
            !classification ||
            row.status !== classification.status ||
            row.statusLabel !== classification.label ||
            row.tone !== classification.tone ||
            row.daysUntilDue !== classification.daysUntilDue
        ) {
            throw new Error(
                "REMINDER_PDF_STATUS_COLOR_MISMATCH"
            );
        }

        const color = COLORS[classification.tone];

        if (!color) {
            throw new Error("REMINDER_PDF_INVALID_STATUS");
        }

        const values = [
            String(row.serialNumber),
            row.customerName + "\n" + row.customerMobile,
            row.loanNumber,
            row.emiLabel,
            formatAmount(row.dueAmount),
            formatAmount(row.lateFee),
            row.statusLabel
        ];

        let next = drawCells(
            document,
            values,
            y,
            color,
            false
        );

        if (next < 0) {
            document.addPage();

            document.setFont("helvetica", "bold");
            document.setFontSize(10);
            document.setTextColor(22, 35, 52);

            document.text(
                "PAISARULE - Reminders & Overdues",
                MARGIN,
                16
            );

            y = drawHeader(23);

            next = drawCells(
                document,
                values,
                y,
                color,
                false
            );

            if (next < 0) {
                throw new Error("REMINDER_PDF_ROW_OVERFLOW");
            }
        }

        y = next;
    }
}

async function addRemindersCenterLogo(
  document: jsPDF,
): Promise<void> {
  const image = new Image();
  image.src = officialLogoUrl;

  try {
    await image.decode();
  } catch {
    throw new Error("Unable to load PAISARULE Reminders logo.");
  }

  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("PAISARULE Reminders logo dimensions invalid.");
  }

  const canvas = window.document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;

  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("PAISARULE Reminders logo canvas unavailable.");
  }

  // PAISARULE_PDF_LOGO_ROUNDED_CORNERS
  const paisaruleLogoRadius = Math.min(canvas.width, canvas.height) * 0.12;
  context.beginPath();
  context.moveTo(paisaruleLogoRadius, 0);
  context.lineTo(canvas.width - paisaruleLogoRadius, 0);
  context.quadraticCurveTo(canvas.width, 0, canvas.width, paisaruleLogoRadius);
  context.lineTo(canvas.width, canvas.height - paisaruleLogoRadius);
  context.quadraticCurveTo(canvas.width, canvas.height, canvas.width - paisaruleLogoRadius, canvas.height);
  context.lineTo(paisaruleLogoRadius, canvas.height);
  context.quadraticCurveTo(0, canvas.height, 0, canvas.height - paisaruleLogoRadius);
  context.lineTo(0, paisaruleLogoRadius);
  context.quadraticCurveTo(0, 0, paisaruleLogoRadius, 0);
  context.closePath();
  context.clip();
  context.drawImage(image, 0, 0, 256, 256);

  const size = 30;
  const pageWidth = document.internal.pageSize.getWidth();

  document.addImage(
    canvas.toDataURL("image/png"),
    "PNG",
    (pageWidth - size) / 2,
    5,
    size,
    size,
    "PAISARULE_REMINDERS_CENTER_LOGO",
    "FAST",
  );
}

async function buildVerifiedPdf(
    signal?: AbortSignal
): Promise<{
    document: jsPDF;
    expectedScope: string;
}> {
    const expectedScope = scopeKey();

    assertScope(expectedScope, signal);

    const scope = getPaisaruleVerifiedNumberingScope();

    if (!scope) {
        throw new Error("REMINDER_PDF_SCOPE_REQUIRED");
    }

    const identity = await loadFinoraServerSettingsIdentity({
        ownerId: scope.ownerId,
        businessId: scope.businessId,
        branchId: scope.branchId
    });

    assertScope(expectedScope, signal);

    if (
        !identity.success ||
        !identity.data.businessName.trim() ||
        !identity.data.branchName.trim()
    ) {
        throw new Error("REMINDER_PDF_IDENTITY_UNAVAILABLE");
    }

    const report = await loadRemindersOverduesReport(signal);

    assertScope(expectedScope, signal);

    const document = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
        compress: true
    });

    document.setProperties({
        title: "PAISARULE Reminders & Overdues",
        creator: "PAISARULE"
    });

    document.setCreationDate(
        new Date(report.serverTimestampMs)
    );

    drawIdentity(document, {
        businessName: identity.data.businessName,
        branchName: identity.data.branchName
    });

    await addRemindersCenterLogo(document);

    assertScope(expectedScope, signal);

    document.setFont("helvetica", "normal");
    document.setFontSize(8);
    document.setTextColor(35);

    document.text(
        "Business Date: " +
        report.businessDate.split("-").reverse().join("/"),
        MARGIN,
        49
    );

    document.text(
        "Installments: " + report.rows.length,
        pageWidth(document) - MARGIN,
        49,
        { align: "right" }
    );

    drawRemindersPdfTable(document, report);

    addFinoraPdfFooters(document);

    assertScope(expectedScope, signal);

    return { document, expectedScope };
}

export async function runRemindersPdfAction(
    action: PdfAction,
    signal?: AbortSignal
): Promise<void> {
    if (
        action !== "download" &&
        action !== "print" &&
        action !== "share"
    ) {
        throw new Error("REMINDER_PDF_ACTION_INVALID");
    }

    const { document, expectedScope } =
        await buildVerifiedPdf(signal);

    assertScope(expectedScope, signal);

    if (action === "download") {
        await downloadFinoraPdf(document, FILE_NAME);
        return;
    }

    if (action === "print") {
        await printFinoraPdf(document);
        return;
    }

    await shareFinoraPdf(document, FILE_NAME, {
        title: "PAISARULE Reminders & Overdues",
        text: "PAISARULE Installment Report",
        dialogTitle: "Share Reminders & Overdues"
    });
}