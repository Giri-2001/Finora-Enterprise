import officialLogoUrl from
    "../../app/assets/paisarule_official_brand.png";

import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

import {
    loadFinoraServerSettingsIdentity
} from "../../services/business/finoraServerSettingsIdentity";

// PAISARULE T6-R7-H
// Read-only responsive reminders workspace.

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Download, Printer, Share2 } from "lucide-react";

import {
    runRemindersPdfAction
} from "../../services/reports/remindersOverduesPdf.D521";

type ReminderExportAction = "download" | "print" | "share";

import {
    reminderRefreshDelay,
    createReminderRefreshGate,
    REMINDER_REFRESH_INTERVAL_MS
} from "../../services/reports/remindersRefresh.D521";

import {
    loadRemindersOverduesReport
} from "../../services/reports/remindersOverduesDataService.D521";

import type {
    RemindersOverduesReport,
    RemindersOverduesRow
} from "../../services/reports/remindersOverduesDataService.D521";

interface Props {
    readonly dataVersion: number;
}

type ReportState =
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "ready"; report: RemindersOverduesReport };

const tones: Record<
    RemindersOverduesRow["tone"],
    string
> = {
    green: "#dcfce7",
    yellow: "#fef9c3",
    orange: "#ffedd5",
    red: "#fee2e2"
};

const widths = [5, 23, 15, 10, 14, 12, 21];

const headers = [
    "S.No",
    "Customer Name / Mobile",
    "Loan Number",
    "EMI Number",
    "Due Amount",
    "Late Fee",
    "Status"
];

const money = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});

const cell: CSSProperties = {
    padding: "10px 7px",
    borderBottom: "1px solid #cbd5e1",
    borderRight: "1px solid #cbd5e1",
    verticalAlign: "middle",
    overflowWrap: "anywhere",
    wordBreak: "normal",
    lineHeight: 1.4
};

const heading: CSSProperties = {
    ...cell,
    fontWeight: 700,
    background: "#e2e8f0",
    color: "#0f172a",
    textAlign: "center"
};

export default function RemindersOverduesPanel({
    dataVersion
}: Props) {
    const [state, setState] = useState<ReportState>({
        kind: "loading"
    });

    const [retry, setRetry] = useState(0);

    const [reportIdentity, setReportIdentity] = useState<{
        businessName: string;
        branchName: string;
    } | null>(null);

    useEffect(() => {
        let active = true;

        setReportIdentity(null);

        const scope = getPaisaruleVerifiedNumberingScope();

        if (
            !scope ||
            !scope.ownerId ||
            !scope.businessId ||
            !scope.branchId ||
            !scope.binding
        ) {
            return;
        }

        const expected = JSON.stringify([
            scope.ownerId,
            scope.businessId,
            scope.branchId,
            scope.binding,
            scope.revision
        ]);

        void (async () => {
            try {
                const response =
                    await loadFinoraServerSettingsIdentity({
                        ownerId: scope.ownerId,
                        businessId: scope.businessId,
                        branchId: scope.branchId
                    });

                const current =
                    getPaisaruleVerifiedNumberingScope();

                if (!active || !current) return;

                const actual = JSON.stringify([
                    current.ownerId,
                    current.businessId,
                    current.branchId,
                    current.binding,
                    current.revision
                ]);

                if (actual !== expected) return;

                if (
                    !response.success ||
                    !response.data.businessName.trim() ||
                    !response.data.branchName.trim()
                ) {
                    return;
                }

                setReportIdentity({
                    businessName:
                        response.data.businessName.trim(),
                    branchName:
                        response.data.branchName.trim()
                });
            } catch {
                if (active) setReportIdentity(null);
            }
        })();

        return () => {
            active = false;
        };
    }, [dataVersion, retry]);

    const [exportAction, setExportAction] =
        useState<ReminderExportAction | null>(null);

    const [exportError, setExportError] =
        useState("");

    const exportController =
        useRef<AbortController | null>(null);

    const exportMounted = useRef(false);

    useEffect(() => {
        exportMounted.current = true;

        return () => {
            exportMounted.current = false;
            exportController.current?.abort();
            exportController.current = null;
        };
    }, []);

    useEffect(() => {
        exportController.current?.abort();
        setExportError("");
    }, [dataVersion]);

    async function handleExport(
        action: ReminderExportAction
    ): Promise<void> {
        if (
            state.kind !== "ready" ||
            !exportMounted.current ||
            exportController.current !== null
        ) return;

        const controller = new AbortController();

        exportController.current = controller;

        setExportAction(action);
        setExportError("");

        try {
            await runRemindersPdfAction(
                action,
                controller.signal
            );
        } catch {
            if (
                exportMounted.current &&
                !controller.signal.aborted
            ) {
                setExportError(
                    "Unable to export the verified report. Please try again."
                );
            }
        } finally {
            if (exportController.current === controller) {
                exportController.current = null;

                if (exportMounted.current) {
                    setExportAction(null);
                }
            }
        }
    }

    const exportDisabled =
        state.kind !== "ready" ||
        exportAction !== null;

    useEffect(() => {
        const controller = new AbortController();
        const gate = createReminderRefreshGate();

        let timer: number | undefined;

        // Reset only when the report lifecycle is replaced.
        // Background refresh must not hide a verified table.
        setState({ kind: "loading" });

        function clearTimer(): void {
            if (timer !== undefined) {
                window.clearTimeout(timer);
                timer = undefined;
            }
        }

        function schedule(delay: number): void {
            clearTimer();

            if (!gate.isActive()) return;

            timer = window.setTimeout(() => {
                timer = undefined;

                if (document.visibilityState !== "hidden") {
                    void refresh();
                }
            }, delay);
        }

        async function refresh(): Promise<void> {
            if (!gate.begin()) return;

            clearTimer();

            const started = performance.now();

            let nextDelay = REMINDER_REFRESH_INTERVAL_MS;

            try {
                const report =
                    await loadRemindersOverduesReport(
                        controller.signal
                    );

                if (
                    !gate.isActive() ||
                    controller.signal.aborted
                ) return;

                nextDelay = reminderRefreshDelay(
                    report.serverTimestampMs,
                    report.nextMidnightMs,
                    Math.max(
                        0,
                        performance.now() - started
                    )
                );

                setState({ kind: "ready", report });
            } catch {
                if (
                    gate.isActive() &&
                    !controller.signal.aborted
                ) {
                    setState({ kind: "error" });
                }
            } finally {
                const refreshAgain = gate.finish();

                if (gate.isActive()) {
                    if (refreshAgain) {
                        void refresh();
                    } else {
                        schedule(nextDelay);
                    }
                }
            }
        }

        function onVisible(): void {
            if (document.visibilityState === "visible") {
                void refresh();
            }
        }

        function onResume(): void {
            if (document.visibilityState !== "hidden") {
                void refresh();
            }
        }

        document.addEventListener(
            "visibilitychange",
            onVisible
        );

        window.addEventListener("focus", onResume);
        window.addEventListener("pageshow", onResume);
        window.addEventListener("online", onResume);

        void refresh();

        return () => {
            gate.dispose();
            controller.abort();
            clearTimer();

            document.removeEventListener(
                "visibilitychange",
                onVisible
            );

            window.removeEventListener("focus", onResume);
            window.removeEventListener("pageshow", onResume);
            window.removeEventListener("online", onResume);
        };
    }, [dataVersion, retry]);

    return (
        <div
            data-testid="reminders-overdues-panel"
            style={{
                width: "100%",
                minWidth: 0,
                maxWidth: "100%",
                boxSizing: "border-box"
            }}
        >
            <header
                style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    textAlign: "center",
                    gap: 5,
                    padding: "12px 8px"
                }}
            >
                <div
                    data-testid="reminders-official-header"
                    style={{
                        display: "grid",
                        gridTemplateColumns:
                            "minmax(0, 1fr) auto minmax(0, 1fr)",
                        alignItems: "center",
                        width: "100%",
                        gap: 8,
                        boxSizing: "border-box"
                    }}
                >
                    <div style={{
                        minWidth: 0,
                        textAlign: "left",
                        overflowWrap: "anywhere",
                        fontSize: 12
                    }}>
                        <strong>PAISARULE</strong>
                        <div>Installment Report</div>
                    </div>

                    <img
                        data-testid="reminders-official-logo"
                        src={officialLogoUrl}
                        alt="PAISARULE"
                        style={{
                            width: "clamp(44px, 9vw, 80px)",
                            aspectRatio: "1 / 1",
                            objectFit: "contain",
                            borderRadius: 10,
                            display: "block"
                        }}
                    />

                    <div style={{
                        minWidth: 0,
                        textAlign: "right",
                        overflowWrap: "anywhere",
                        fontSize: 12
                    }}>
                        {reportIdentity ? (
                            <>
                                <strong>
                                    {reportIdentity.businessName}
                                </strong>
                                <div>
                                    {reportIdentity.branchName}
                                </div>
                            </>
                        ) : (
                            <span>
                                Identity unavailable
                            </span>
                        )}
                    </div>
                </div>

                <h2 style={{
                    margin: 0,
                    fontSize: "clamp(18px, 3vw, 24px)"
                }}>
                    Reminders &amp; Overdues
                </h2>

                <p style={{
                    margin: 0,
                    fontSize: 13,
                    opacity: 0.85
                }}>
                    Upcoming EMI Reminders &amp;
                    Outstanding Installment Tracking
                </p>
            </header>

            <div
                data-testid="reminders-export-actions"
                role="group"
                aria-label="Report export actions"
                aria-busy={exportAction !== null}
                style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: 8,
                    padding: "8px 0 12px",
                    width: "100%",
                    boxSizing: "border-box"
                }}
            >
                {([
                    {
                        action: "download",
                        label: "Download",
                        Icon: Download
                    },
                    {
                        action: "print",
                        label: "Print",
                        Icon: Printer
                    },
                    {
                        action: "share",
                        label: "Share",
                        Icon: Share2
                    }
                ] as const).map(({ action, label, Icon }) => (
                    <button
                        key={action}
                        type="button"
                        data-testid={"reminders-export-" + action}
                        disabled={exportDisabled}
                        aria-label={label + " PDF report"}
                        onClick={() => {
                            void handleExport(action);
                        }}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 7,
                            flex: "1 1 100px",
                            minWidth: 0,
                            maxWidth: 180,
                            minHeight: 42,
                            padding: "8px 12px",
                            border: "1px solid currentColor",
                            borderRadius: 8,
                            background: "transparent",
                            color: "inherit",
                            font: "inherit",
                            fontSize: 12,
                            fontWeight: 600,
                            opacity: exportDisabled ? 0.5 : 1,
                            cursor: exportDisabled
                                ? "not-allowed"
                                : "pointer"
                        }}
                    >
                        <Icon
                            size={16}
                            aria-hidden="true"
                            style={{ flexShrink: 0 }}
                        />
                        <span>{label}</span>
                    </button>
                ))}
            </div>

            {exportAction !== null && (
                <div
                    role="status"
                    aria-live="polite"
                    style={{
                        textAlign: "center",
                        fontSize: 12,
                        padding: 8
                    }}
                >
                    Preparing verified PDF...
                </div>
            )}

            {exportError && (
                <div
                    role="alert"
                    style={{
                        color: "#b91c1c",
                        background: "#fee2e2",
                        borderRadius: 8,
                        padding: 10,
                        fontSize: 12,
                        textAlign: "center"
                    }}
                >
                    {exportError}
                </div>
            )}

            {state.kind === "loading" && (
                <div
                    role="status"
                    aria-live="polite"
                    style={{
                        padding: 24,
                        textAlign: "center"
                    }}
                >
                    Loading verified installment report...
                </div>
            )}

            {state.kind === "error" && (
                <div
                    role="alert"
                    style={{
                        padding: 20,
                        textAlign: "center"
                    }}
                >
                    <p>
                        Cloud installment report is unavailable.
                        No financial amounts have been assumed.
                    </p>

                    <button
                        type="button"
                        onClick={() => setRetry(n => n + 1)}
                        style={{
                            padding: "8px 20px",
                            cursor: "pointer"
                        }}
                    >
                        Retry
                    </button>
                </div>
            )}

            {state.kind === "ready" && (
                <>
                    <div style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 0",
                        fontSize: 12
                    }}>
                        <span>
                            Business Date:{" "}
                            {state.report.businessDate
                                .split("-")
                                .reverse()
                                .join("/")}
                        </span>

                        <span>
                            Installments: {state.report.rows.length}
                        </span>
                    </div>

                    <div
                        role="region"
                        aria-label="Reminders and overdues table"
                        tabIndex={0}
                        style={{
                            width: "100%",
                            maxWidth: "100%",
                            overflowX: "auto",
                            border: "1px solid #cbd5e1",
                            borderRadius: 8,
                            boxSizing: "border-box"
                        }}
                    >
                        <table
                            style={{
                                width: "100%",
                                minWidth: 680,
                                borderCollapse: "collapse",
                                tableLayout: "fixed",
                                fontSize: 12,
                                color: "#0f172a"
                            }}
                        >
                            <colgroup>
                                {widths.map((width, index) => (
                                    <col
                                        key={index}
                                        style={{
                                            width: `${width}%`
                                        }}
                                    />
                                ))}
                            </colgroup>

                            <thead>
                                <tr>
                                    {headers.map(label => (
                                        <th
                                            key={label}
                                            scope="col"
                                            style={heading}
                                        >
                                            {label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>

                            <tbody>
                                {state.report.rows.map(row => (
                                    <tr
                                        key={row.key}
                                        data-status={row.status}
                                        style={{
                                            backgroundColor:
                                                tones[row.tone]
                                        }}
                                    >
                                        <td style={{
                                            ...cell,
                                            textAlign: "center"
                                        }}>
                                            {row.serialNumber}
                                        </td>

                                        <td style={cell}>
                                            <strong>
                                                {row.customerName}
                                            </strong>
                                            <div>
                                                {row.customerMobile}
                                            </div>
                                        </td>

                                        <td style={cell}>
                                            {row.loanNumber}
                                        </td>

                                        <td style={{
                                            ...cell,
                                            textAlign: "center"
                                        }}>
                                            {row.emiLabel}
                                        </td>

                                        <td style={{
                                            ...cell,
                                            textAlign: "right",
                                            fontVariantNumeric:
                                                "tabular-nums"
                                        }}>
                                            {money.format(row.dueAmount).replace(/\.00$/, "")}
                                        </td>

                                        <td style={{
                                            ...cell,
                                            textAlign: "right",
                                            fontVariantNumeric:
                                                "tabular-nums"
                                        }}>
                                            {money.format(row.lateFee).replace(/\.00$/, "")}
                                        </td>

                                        <td style={{
                                            ...cell,
                                            fontWeight: 700
                                        }}>
                                            {row.statusLabel}
                                        </td>
                                    </tr>
                                ))}

                                {state.report.rows.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={7}
                                            style={{
                                                ...cell,
                                                background: "#ffffff",
                                                textAlign: "center",
                                                padding: 24
                                            }}
                                        >
                                            No upcoming or overdue
                                            installments.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
}