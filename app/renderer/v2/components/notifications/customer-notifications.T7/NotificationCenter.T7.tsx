import { useCallback, useEffect, useRef, useState } from "react";
import {
    Bell, Mail, CheckCheck, RefreshCw,
    AlertCircle, Clock, X
} from "lucide-react";

import "./notification-center.T7.css";

export interface NotificationRow {
    notificationId: string;
    customerId: string;
    notificationType: string;
    sourceReference: string;
    loanNumber: string | null;
    businessDate: string;
    amountPaise: string | null;
    disbursedAmountPaise?: string | null;
    recipientEmail: string | null;
    status: string;
    sentAt: string | null;
    deliveredAt: string | null;
    failedAt: string | null;
    scheduledAt: string | null;
    createdAt: string;
    failureCode: string | null;
    failureReason: string | null;
    unread: boolean;
}

export interface NotificationPage {
    today: string;
    keepFrom: string;
    selectedDate: string;
    unreadCount: string;
    totalCount: string;
    sentCount: string;
    failedCount: string;
    deliveredCount: string;
    rows: NotificationRow[];
}

export interface NotificationInboxApi {
    list(input: {
        date?: string;
        limit: number;
        offset: number;
    }, signal?: AbortSignal): Promise<NotificationPage>;

    markRead(id: string): Promise<{status: string}>;

    markAllRead(): Promise<{status: string}>;

    resend?(id: string): Promise<{status: string}>;
}

interface Props {
    api: NotificationInboxApi;
    scopeKey: string;
    onClose: () => void;
    onUnreadCount: (count: number) => void;
}

const LABELS: Record<string,string> = {
    MEMBERSHIP_WELCOME: "Membership Welcome",
    LOAN_DISBURSEMENT: "Loan Disbursement",
    COLLECTION_RECEIPT: "Collection Receipt",
    UPCOMING_EMI: "Upcoming EMI",
    OVERDUE_EMI: "Overdue EMI"
};

const STATES: Record<string,string> = {
    SENT: "Sent",
    DELIVERED: "Delivered",
    FAILED: "Failed",
    QUEUED: "Queued",
    QUOTA_PENDING: "Next-day Queue",
    PROCESSING: "Sending",
    SKIPPED_EMAIL: "Email Verification Required",
    CANCELLED_OFF: "Notifications Disabled",
    RECONCILIATION_REQUIRED: "Delivery Confirmation Pending"
};

export function formatNotificationTime(value?: string | null): string {
    if (!value) return "Not confirmed";

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
        return "Not confirmed";
    }

    return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
    }).format(date);
}

function formatBusinessDate(value: string): string {
    return /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? value.split("-").reverse().join("-")
        : "Not available";
}

function formatAmount(value: string): string {
    if (!/^\d+$/.test(value)) return "Not available";

    const n = BigInt(value);

    return "\u20B9" +
        new Intl.NumberFormat("en-IN").format(n / 100n) +
        "." + String(n % 100n).padStart(2,"0");
}

function count(value: string): number {
    const n = Number(value);

    if (!Number.isSafeInteger(n) || n < 0) {
        throw new Error("Invalid notification count");
    }

    return n;
}

function Card({
    item,
    busy,
    onRead,
    onResend
}: {
    item: NotificationRow;
    busy: boolean;
    onRead: () => void;
    onResend?: () => void;
}) {
    const failed = item.status === "FAILED";
    const resendAllowed =
        failed || item.status === "SKIPPED_EMAIL";

    const tone =
        item.status === "DELIVERED" ? "success" :
        failed ? "danger" :
        item.status === "SENT" ? "info" : "neutral";

    return (
        <article className={
            "pn-card" +
            (item.unread ? " pn-unread" : "") +
            (item.status === "DELIVERED" ? " pn-card-delivered" :
             item.status === "FAILED" ? " pn-card-failed" :
             item.status === "SENT" ? " pn-card-sent" : "")
        }>
            <div className="pn-card-heading">
                <Mail size={19} aria-hidden="true"/>
                <strong>
                    {LABELS[item.notificationType] ??
                        item.notificationType}
                </strong>
            </div>

            <span className={"pn-status pn-" + tone}>
                {STATES[item.status] ?? item.status}
            </span>

            <div className="pn-customer">
                {item.customerId}
            </div>

            {item.recipientEmail && (
                <div className="pn-muted pn-wrap">
                    {item.recipientEmail}
                </div>
            )}

            {item.amountPaise !== null && (
                <div className="pn-amount">
                    {formatAmount(item.amountPaise)}
                </div>
            )}

            {item.disbursedAmountPaise && (
                <div className="pn-muted">
                    Disbursed: {formatAmount(
                        item.disbursedAmountPaise
                    )}
                </div>
            )}

            <dl className="pn-details">
                <dt>Reference</dt>
                <dd>{item.sourceReference}</dd>

                {item.loanNumber && <>
                    <dt>Loan number</dt>
                    <dd>{item.loanNumber}</dd>
                </>}

                <dt>Sent</dt>
                <dd>{formatNotificationTime(item.sentAt)}</dd>

                {item.deliveredAt &&
                    Number.isFinite(new Date(item.deliveredAt).getTime()) && <>
                        <dt>Delivered time</dt>
                        <dd>{formatNotificationTime(item.deliveredAt)}</dd>
                    </>}

                {item.failedAt && <>
                    <dt>Failed</dt>
                    <dd>{formatNotificationTime(item.failedAt)}</dd>
                </>}

                {item.status === "QUOTA_PENDING" && <>
                    <dt>Next send</dt>
                    <dd>{formatNotificationTime(item.scheduledAt)}</dd>
                </>}
            </dl>

            {(
                failed ||
                item.status === "SKIPPED_EMAIL" ||
                item.status === "RECONCILIATION_REQUIRED"
            ) && (
                <div className="pn-error">
                    <AlertCircle size={15}/>
                    <span>
                        {item.failureReason ??
                            item.failureCode ??
                            "Delivery confirmation unavailable."}
                    </span>
                </div>
            )}

            <div className="pn-card-actions">
                {resendAllowed && (
                    <button
                        type="button"
                        className="pn-button pn-resend"
                        disabled={busy || !onResend}
                        title={onResend ? undefined : "Resend is not available through this connection"}
                        onClick={onResend}
                    >
                        <RefreshCw size={15}/> Resend
                    </button>
                )}

                <button
                    type="button"
                    className="pn-button pn-read"
                    disabled={busy || !item.unread}
                    onClick={onRead}
                >
                    <CheckCheck size={15}/>
                    {item.unread ? "Mark as Read" : "Read"}
                </button>
            </div>
        </article>
    );
}

export default function NotificationCenter({
    api,
    scopeKey,
    onClose,
    onUnreadCount
}: Props) {
    const [page,setPage] =
        useState<NotificationPage | null>(null);

    const [selectedDate,setSelectedDate] = useState("");
    const [offset,setOffset] = useState(0);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");

    const mounted = useRef(false);
    const actionLock = useRef(false);
    const request = useRef<AbortController | null>(null);
    const activeScope = useRef(scopeKey);
    activeScope.current = scopeKey;

    const limit = 40;

    const load = useCallback(async () => {
        const expected = scopeKey;

        request.current?.abort();

        const controller = new AbortController();

        request.current = controller;

        setLoading(true);
        setError("");

        try {
            const response = await api.list({
                date: selectedDate || undefined,
                limit,
                offset
            },controller.signal);

            if (
                controller.signal.aborted ||
                !mounted.current ||
                activeScope.current !== expected
            ) return;

            setPage(response);
            onUnreadCount(count(response.unreadCount));
        } catch {
            if (!controller.signal.aborted && mounted.current &&
                activeScope.current === expected) {
                setError("Unable to load notifications. Please refresh.");
            }
        } finally {
            if (!controller.signal.aborted && mounted.current &&
                activeScope.current === expected) {
                setLoading(false);
            }
        }
    },[api,scopeKey,selectedDate,offset,onUnreadCount]);

    useEffect(() => {
        mounted.current = true;

        return () => {
            mounted.current = false;
            request.current?.abort();
        };
    },[]);

    useEffect(() => {
        setPage(null);
        setSelectedDate("");
        setOffset(0);
    },[scopeKey]);

    useEffect(() => {
        void load();

        return () => {
            request.current?.abort();
        };
    },[load]);

    async function mutate(
        operation: () => Promise<{status: string}>,
        allowed: string[]
    ) {
        if (actionLock.current) return;

        const expected = scopeKey;

        actionLock.current = true;
        setBusy(true);
        setError("");

        try {
            const outcome = await operation();

            if (!mounted.current ||
                activeScope.current !== expected) return;

            if (!allowed.includes(outcome.status)) {
                throw new Error("NOT_CONFIRMED");
            }

            await load();

        } catch {
            if (mounted.current &&
                activeScope.current === expected) {
                setError(
                    "Action not confirmed. Refresh before trying again."
                );
            }
        } finally {
            actionLock.current = false;

            if (mounted.current) setBusy(false);
        }
    }

    return (
        <section className="pn-center" aria-label="Customer notifications">
            <header className="pn-header">
                <div>
                    <h2><Bell size={24}/> Customer Notifications</h2>
                    {page && count(page.unreadCount) > 0 && (
                        <span className="pn-unread-pill">
                            {page.unreadCount} unread
                        </span>
                    )}
                </div>

                <div className="pn-toolbar">
                    <button
                        className="pn-button"
                        type="button"
                        disabled={busy || loading}
                        onClick={() => void load()}
                        aria-label="Refresh notifications"
                    >
                        <RefreshCw size={17}/>
                    </button>

                    <button
                        className="pn-button"
                        type="button"
                        onClick={onClose}
                        aria-label="Close notifications"
                    >
                        <X size={20}/>
                    </button>
                </div>
            </header>

            <div className="pn-toolbar pn-filter">
                <label>
                    Notification date
                    <input
                        type="date"
                        min={page?.keepFrom}
                        max={page?.today}
                        value={selectedDate ||
                            page?.selectedDate || ""}
                        disabled={!page || busy}
                        onChange={e => {
                            setOffset(0);
                            setSelectedDate(e.target.value);
                        }}
                    />
                </label>

                <button
                    type="button"
                    className="pn-button pn-primary"
                    disabled={busy || loading || !page}
                    onClick={() => void mutate(
                        () => api.markAllRead(),
                        ["READ"]
                    )}
                >
                    <CheckCheck size={17}/> Mark All Read
                </button>
            </div>

            {page && (
                <div className="pn-summary">
                    <div><span>Sent</span><strong>{page.sentCount}</strong></div>
                    <div><span>Delivered</span><strong>{page.deliveredCount}</strong></div>
                    <div><span>Failed</span><strong>{page.failedCount}</strong></div>
                </div>
            )}

            {error && (
                <div className="pn-error" role="alert">{error}</div>
            )}

            {loading ? (
                <div className="pn-empty" role="status">
                    <Clock size={22}/> Loading notifications...
                </div>
            ) : page && page.rows.length === 0 ? (
                <div className="pn-empty">
                    <Bell size={30}/>
                    No notifications for this date.
                </div>
            ) : (
                <div className="pn-grid">
                    {page?.rows.map(item => (
                        <Card
                            key={item.notificationId}
                            item={item}
                            busy={busy}
                            onRead={() => void mutate(
                                () => api.markRead(
                                    item.notificationId
                                ),["READ"]
                            )}
                            onResend={api.resend ? () => void mutate(
                                () => api.resend!(item.notificationId),
                                ["QUEUED"]
                            ) : undefined}
                        />
                    ))}
                </div>
            )}

            {page && count(page.totalCount)>limit && (
                <div className="pn-pagination">
                    <button
                        type="button"
                        className="pn-button"
                        disabled={offset===0 || loading || busy}
                        onClick={() => setOffset(
                            Math.max(0,offset-limit)
                        )}
                    >
                        Previous
                    </button>

                    <span className="pn-muted">
                        Page {Math.floor(offset/limit)+1}
                    </span>

                    <button
                        type="button"
                        className="pn-button"
                        disabled={
                            offset+limit>=count(page.totalCount) ||
                            loading || busy
                        }
                        onClick={() => setOffset(offset+limit)}
                    >
                        Next
                    </button>
                </div>
            )}

            {page && (
                <footer className="pn-muted pn-history-note">
                    History from {formatBusinessDate(page.keepFrom)}
                    {" "}to {formatBusinessDate(page.today)}.
                    Delivery timestamps use IST.
                </footer>
            )}
        </section>
    );
}