import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useState
} from "react";
import type { CSSProperties } from "react";
import { useTheme } from "../../../themes/provider";
import "./customer-notification-data.T7.css";
import CustomerConsentOtpDialog from "./CustomerConsentOtpDialog.T1";
import type { CustomerConsentOtpApi } from "./customerConsentOtp.T1";

export interface CustomerNotificationPreference {
    customerId: string;
    registeredEmail: string | null;
    enabled: boolean;
    eligibleToEnable: boolean;
    verificationRequired: boolean;
    verificationReason: string | null;
    firstEnabledAt: string | null;
    lastEnabledAt: string | null;
    lastDisabledAt: string | null;
    revision: string;
}

export interface CustomerNotificationApi extends Partial<CustomerConsentOtpApi> {
    preference(
        customerId: string,
        signal?: AbortSignal
    ): Promise<CustomerNotificationPreference>;

    toggle(
        customerId: string,
        enabled: boolean
    ): Promise<void>;
}

export const CustomerNotificationApiContext =
    createContext<CustomerNotificationApi | null>(null);

type Customer = {
    id: string;
    name: string;
};

type Props = {
    customers: readonly Customer[];
    onBack: () => void;
};

function timestamp(value: string | null): string {
    if (!value) return "--";

    const date = new Date(value);

    if (!Number.isFinite(date.getTime()))
        return "Unavailable";

    return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
    }).format(date) + " IST";
}

function reason(p: CustomerNotificationPreference): string {
    if (!p.registeredEmail) return "Email not registered";

    if (p.verificationReason === "CONSENT_REQUIRED")
        return "Customer consent required";

    if (
        p.verificationReason ===
        "LATEST_EMAIL_VERIFICATION_REQUIRED"
    ) return "Email verification required";

    return p.eligibleToEnable
        ? ""
        : "Not eligible";
}

export default function CustomerNotificationData({
    customers,
    onBack
}: Props) {

    const { theme } = useTheme();
    const api = useContext(CustomerNotificationApiContext);

    const [consentTarget,setConsentTarget]=useState<{
        customerId:string;
        customerName:string;
        email:string;
    }|null>(null);

    const otpApi:CustomerConsentOtpApi|null=
        api?.issueConsentOtp && api?.verifyConsentOtp
            ? {
                issueConsentOtp:api.issueConsentOtp,
                verifyConsentOtp:api.verifyConsentOtp
              }
            : null;

    const [page, setPage] = useState(0);
    const [refreshVersion, setRefreshVersion] = useState(0);

    const [rows, setRows] = useState<
        Record<string, CustomerNotificationPreference>
    >({});

    const [failed, setFailed] =
        useState<Record<string, boolean>>({});

    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [message, setMessage] = useState("");

    const mounted = useRef(false);
    const actionLock = useRef(false);

    const pageSize = 8;
    const pageCount = Math.max(
        1, Math.ceil(customers.length / pageSize)
    );

    const currentPage = Math.min(page, pageCount - 1);

    const visible = customers.slice(
        currentPage * pageSize,
        (currentPage + 1) * pageSize
    );

    useEffect(() => {
        mounted.current = true;

        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {

        const controller = new AbortController();
        let active = true;

        setRows({});
        setFailed({});
        setLoading(true);

        async function load() {

            try {
                if (!api) return;

                const current = customers.slice(
                    currentPage * pageSize,
                    (currentPage + 1) * pageSize
                );

                // Sequential reads preserve native request limits.
                for (const customer of current) {

                    if (!active || controller.signal.aborted)
                        return;

                    try {
                        const value = await api.preference(
                            customer.id,
                            controller.signal
                        );

                        if (!active || controller.signal.aborted)
                            return;

                        setRows(previous => ({
                            ...previous,
                            [customer.id]: value
                        }));

                    } catch {
                        if (!active || controller.signal.aborted)
                            return;

                        setFailed(previous => ({
                            ...previous,
                            [customer.id]: true
                        }));
                    }
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void load();

        return () => {
            active = false;
            controller.abort();
        };

    }, [api, customers, currentPage, refreshVersion]);

    async function change(customerId: string) {

        const preference = rows[customerId];

        if (
            !api || !preference || loading ||
            consentTarget || actionLock.current
        ) return;

        const enabled = !preference.enabled;

        // Missing email, consent or verification cannot enable.
        if (
            enabled &&
            (!preference.registeredEmail ||
             !preference.eligibleToEnable ||
             preference.verificationRequired)
        ) return;

        actionLock.current = true;
        setBusy(customerId);
        setMessage("");

        try {
            await api.toggle(customerId, enabled);

            if (mounted.current) {
                setMessage("Notification preference updated.");
            }

        } catch {
            if (mounted.current) {
                setMessage(
                    "Change could not be confirmed. Refreshing server status."
                );
            }
        } finally {

            actionLock.current = false;

            if (mounted.current) {
                setLoading(true);
                setBusy(null);
                setRefreshVersion(value => value + 1);
            }
        }
    }

    return (
        <section
            aria-label="Customer Data"
            className="pcd-page"
            style={{
                "--pcd-page": theme.colors.background.page,
                "--pcd-surface": theme.colors.background.surface,
                "--pcd-muted": theme.colors.background.surfaceMuted,
                "--pcd-text": theme.colors.text.primary,
                "--pcd-secondary": theme.colors.text.secondary,
                "--pcd-border": theme.colors.border.default,
                "--pcd-accent": theme.colors.brand.accent,
                "--pcd-shadow": theme.components.card.shadow
            } as CSSProperties}
        >
            <div className="pcd-header">
                <h2>Customer Data</h2>
                <button type="button" onClick={onBack}>
                    Back to Customers
                </button>
            </div>

            <p className="pcd-count">Total Customers: <strong>{customers.length}</strong></p>

            {!api && (
                <p role="status">
                    Notification connection unavailable.
                </p>
            )}

            {message && <p role="status">{message}</p>}

            {customers.length === 0 ? (
                <p role="status">No customers available.</p>
            ) : (
                <div className="pcd-table-scroll">
                    <table className="pcd-table">
                        <thead>
                            <tr>
                                {[
                                    "Customer Name",
                                    "Email ID",
                                    "Notification",
                                    "Last Enabled",
                                    "Last Disabled"
                                ].map(label => (
                                    <th key={label} scope="col"
                                        >
                                        {label}
                                    </th>
                                ))}
                            </tr>
                        </thead>

                        <tbody>
                            {visible.map(customer => {

                                const p = rows[customer.id];

                                const effectiveOn = Boolean(
                                    p?.enabled &&
                                    p.registeredEmail &&
                                    p.eligibleToEnable &&
                                    !p.verificationRequired
                                );

                                const canEnable = Boolean(
                                    p?.registeredEmail &&
                                    p.eligibleToEnable &&
                                    !p.verificationRequired
                                );

                                const disabled = Boolean(
                                    !p || loading || busy ||
                                    (!p.enabled && !canEnable)
                                );

                                return (
                                    <tr key={customer.id}>
                                        <td >
                                            <strong>{customer.name}</strong>
                                            <div><small>{customer.id}</small></div>
                                        </td>

                                        <td >
                                            {p
                                                ? p.registeredEmail ||
                                                  "Not registered"
                                                : failed[customer.id]
                                                    ? "Unavailable"
                                                    : "--"}

                                            {otpApi && p?.registeredEmail && (
                                                <div className="pcd-verify-row">
                                                    <button
                                                        type="button"
                                                        className={
                                                            canEnable
                                                                ? "pcd-verify is-verified"
                                                                : "pcd-verify is-unverified"
                                                        }
                                                        disabled={
                                                            canEnable ||
                                                            loading ||
                                                            Boolean(busy)
                                                        }
                                                        onClick={()=>{
                                                            if(!p.registeredEmail)
                                                                return;

                                                            setConsentTarget({
                                                                customerId:customer.id,
                                                                customerName:customer.name,
                                                                email:p.registeredEmail
                                                            });
                                                        }}
                                                    >
                                                        {canEnable
                                                            ? "Verified"
                                                            : "Verify"}
                                                    </button>
                                                </div>
                                            )}
                                        </td>

                                        <td >
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-label={
                                                    "Notifications for " +
                                                    customer.name
                                                }
                                                aria-checked={effectiveOn}
                                                disabled={disabled}
                                                onClick={() =>
                                                    void change(customer.id)
                                                }
                                                className="pcd-switch" data-verified={Boolean(p)}
                                            >
                                                {!p
                                                    ? "--"
                                                    : effectiveOn
                                                        ? "ON"
                                                        : "OFF"}
                                            </button>

                                            <div>
                                                <small>
                                                    {p
                                                        ? (
                                                            otpApi &&
                                                            p.registeredEmail &&
                                                            !canEnable
                                                                ? "Verify email to enable"
                                                                : reason(p)
                                                          )
                                                        : failed[customer.id]
                                                            ? "Unable to verify"
                                                            : loading
                                                                ? "Checking..."
                                                                : "Unavailable"}
                                                </small>
                                            </div>

                                            {p?.enabled && !effectiveOn && (
                                                <small>
                                                    Delivery blocked.
                                                    Stored preference remains
                                                    enabled; click to disable.
                                                </small>
                                            )}
                                        </td>

                                        <td >
                                            {timestamp(p?.lastEnabledAt ?? null)}
                                        </td>

                                        <td >
                                            {timestamp(p?.lastDisabledAt ?? null)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {consentTarget && otpApi && api && (
                <CustomerConsentOtpDialog
                    {...consentTarget}
                    api={otpApi}
                    checkEmail={async signal=>{
                        const current=await api.preference(
                            consentTarget.customerId,
                            signal
                        );

                        return (
                            current.registeredEmail===
                            consentTarget.email
                        );
                    }}
                    onClose={()=>setConsentTarget(null)}
                    onVerified={()=>{
                        setConsentTarget(null);
                        setMessage(
                            "Customer email verification confirmed. Enable notifications when required."
                        );
                        setLoading(true);
                        setRefreshVersion(value=>value+1);
                    }}
                />
            )}

            <div className="pcd-pagination">
                <button type="button"
                    disabled={currentPage===0 || Boolean(busy)}
                    onClick={() =>
                        setPage(Math.max(0,currentPage-1))
                    }>
                    Previous
                </button>

                <span>{currentPage+1} / {pageCount}</span>

                <button type="button"
                    disabled={
                        currentPage+1>=pageCount ||
                        Boolean(busy)
                    }
                    onClick={() => setPage(currentPage+1)}>
                    Next
                </button>

                <button type="button"
                    disabled={loading || Boolean(busy)}
                    onClick={() =>
                        setRefreshVersion(value=>value+1)
                    }>
                    Refresh
                </button>
            </div>
        </section>
    );
}