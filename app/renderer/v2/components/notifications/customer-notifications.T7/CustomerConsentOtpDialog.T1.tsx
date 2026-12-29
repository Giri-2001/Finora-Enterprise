import {
    useEffect,
    useRef,
    useState
} from "react";

import {
    clockLabel,
    remainingSeconds,
    type CustomerConsentOtpApi
} from "./customerConsentOtp.T1";

type Props={
    customerId:string;
    customerName:string;
    email:string;
    api:CustomerConsentOtpApi;
    checkEmail:(signal:AbortSignal)=>Promise<boolean>;
    onClose:()=>void;
    onVerified:()=>void;
};

const messages:Record<string,string>={
    CUSTOMER_EMAIL_MISSING:"Please register a valid customer email.",
    CONSENT_CONFIRMATION_REQUIRED:"Confirm customer permission first.",
    DELIVERY_INACTIVE:"OTP delivery could not be confirmed. Please resend after the cooldown.",
    STALE_CHALLENGE:"This OTP is no longer active. Send a new OTP.",
    OTP_NOT_FOUND:"Send an OTP before verification.",
    OTP_NOT_ACTIVE:"This OTP is no longer active.",
    OTP_EXPIRED:"OTP expired. Please resend a new OTP.",
    OTP_INCORRECT:"Incorrect OTP. Please check the code.",
    EMAIL_CHANGED:"Customer email changed. Close and refresh Customer Data.",
    RATE_LIMITED:"OTP request limit reached. Please try again later."
};

export default function CustomerConsentOtpDialog({
    customerId,
    customerName,
    email,
    api,
    checkEmail,
    onClose,
    onVerified
}:Props) {

    const dialogRef=useRef<HTMLDialogElement>(null);
    const mounted=useRef(false);
    const request=useRef<AbortController|null>(null);
    const locked=useRef(false);

    const [permission,setPermission]=useState(false);
    const [busy,setBusy]=useState(false);
    const [code,setCode]=useState("");
    const [challenge,setChallenge]=useState<string|null>(null);
    const [expiresAt,setExpiresAt]=useState(0);
    const [resendAt,setResendAt]=useState(0);
    const [now,setNow]=useState(Date.now());
    const [message,setMessage]=useState("");

    useEffect(()=>{
        mounted.current=true;

        const dialog=dialogRef.current;

        if(dialog && !dialog.open) dialog.showModal();

        const timer=window.setInterval(
            ()=>setNow(Date.now()),
            1000
        );

        return ()=>{
            mounted.current=false;
            request.current?.abort();
            window.clearInterval(timer);

            if(dialog?.open) dialog.close();
        };
    },[]);

    const remaining=remainingSeconds(expiresAt,now);
    const resendRemaining=remainingSeconds(resendAt,now);

    async function send(){

        if (
            locked.current ||
            !permission ||
            Date.now()<resendAt
        ) return;

        locked.current=true;
        setBusy(true);
        setCode("");
        setMessage("");

        const controller=new AbortController();
        request.current=controller;

        try {
            if(!(await checkEmail(controller.signal))) {
                if(mounted.current) {
                    setMessage(messages.EMAIL_CHANGED);
                    setChallenge(null);
                }
                return;
            }

            const output=await api.issueConsentOtp(
                customerId,true,controller.signal
            );

            if(!mounted.current || controller.signal.aborted)
                return;

            if(output.status==="ALREADY_VERIFIED") {
                onVerified();
                return;
            }

            if(output.status==="DELIVERY_ACCEPTED") {
                setChallenge(output.challengeId);
                setExpiresAt(output.expiresAt);
                setResendAt(Date.now()+60000);
                setNow(Date.now());
                setMessage("OTP sent to the registered customer email.");
                return;
            }

            if(
                output.status==="RESEND_COOLDOWN" ||
                output.status==="RATE_LIMITED"
            ) {
                setResendAt(Date.now()+output.retryAfterMs);
                setMessage(
                    output.status==="RESEND_COOLDOWN"
                        ? "Please wait before resending."
                        : messages.RATE_LIMITED
                );
                return;
            }

            setChallenge(null);
            setExpiresAt(0);

            if(output.status==="DELIVERY_INACTIVE") {
                setResendAt(Date.now()+60000);
            }

            setMessage(
                messages[output.status] ||
                "OTP request could not be completed."
            );

        } catch {
            if(mounted.current && !controller.signal.aborted) {
                setMessage(
                    "OTP request could not be confirmed. Wait before resending."
                );

                setChallenge(null);
                setResendAt(Date.now()+60000);
            }

        } finally {
            locked.current=false;

            if(mounted.current) setBusy(false);
        }
    }

    async function verify(){

        if (
            locked.current ||
            !challenge ||
            !/^\d{6}$/.test(code) ||
            Date.now()>=expiresAt
        ) return;

        locked.current=true;
        setBusy(true);
        setMessage("");

        const controller=new AbortController();
        request.current=controller;

        try {
            if(!(await checkEmail(controller.signal))) {
                if(mounted.current) {
                    setChallenge(null);
                    setCode("");
                    setMessage(messages.EMAIL_CHANGED);
                }
                return;
            }

            const output=await api.verifyConsentOtp(
                customerId,
                challenge,
                code,
                controller.signal
            );

            if(!mounted.current || controller.signal.aborted)
                return;

            setCode("");

            if(output.status==="VERIFIED") {
                onVerified();
                return;
            }

            setMessage(
                messages[output.status] ||
                "Verification could not be completed."
            );

            if(output.status!=="OTP_INCORRECT") {
                setChallenge(null);
                setExpiresAt(0);

                if(output.status==="RATE_LIMITED") {
                    setResendAt(Date.now()+3600000);
                }
            }

        } catch {
            if(mounted.current && !controller.signal.aborted) {
                setCode("");
                setMessage(
                    "Verification could not be confirmed. Refresh Customer Data to check."
                );
            }

        } finally {
            locked.current=false;

            if(mounted.current) setBusy(false);
        }
    }

    return (
        <dialog
            ref={dialogRef}
            className="pcd-otp-dialog"
            aria-labelledby="pcd-otp-title"
            onCancel={event=>{
                event.preventDefault();
                if(!locked.current) onClose();
            }}
        >
            <div className="pcd-otp-heading">
                <h2 id="pcd-otp-title">Verify Customer Email</h2>

                <button
                    type="button"
                    aria-label="Close email verification"
                    disabled={busy}
                    onClick={onClose}
                >
                    ×
                </button>
            </div>

            <div className="pcd-otp-identity">
                <strong>{customerName}</strong>
                <small>{customerId}</small>
                <span>{email}</span>
            </div>

            <label className="pcd-otp-consent">
                <input
                    type="checkbox"
                    checked={permission}
                    disabled={busy || Boolean(challenge)}
                    onChange={event=>
                        setPermission(event.target.checked)
                    }
                />
                <span>
                    Customer permits sending a verification email
                    to confirm consent for loan, collection and
                    repayment reminder notifications.
                </span>
            </label>

            {!challenge && (
                <button
                    type="button"
                    className="pcd-otp-primary"
                    disabled={
                        busy ||
                        !permission ||
                        resendRemaining>0
                    }
                    onClick={()=>void send()}
                >
                    {busy
                        ? "Sending..."
                        : resendRemaining>0
                            ? "Resend in "+clockLabel(resendRemaining)
                            : "Send OTP"}
                </button>
            )}

            {challenge && (
                <form
                    className="pcd-otp-form"
                    onSubmit={event=>{
                        event.preventDefault();
                        void verify();
                    }}
                >
                    <label htmlFor="pcd-customer-otp">
                        Enter customer OTP
                    </label>

                    <input
                        id="pcd-customer-otp"
                        className="pcd-otp-input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={code}
                        disabled={busy || remaining===0}
                        onChange={event=>
                            setCode(
                                event.target.value
                                    .replace(/\D/g,"")
                                    .slice(0,6)
                            )
                        }
                        placeholder="000000"
                    />

                    <div className="pcd-otp-time">
                        <span>
                            {remaining>0
                                ? "Expires in "+clockLabel(remaining)
                                : "OTP expired"}
                        </span>

                        <button
                            type="button"
                            disabled={busy || resendRemaining>0}
                            onClick={()=>void send()}
                        >
                            {resendRemaining>0
                                ? "Resend in "+clockLabel(resendRemaining)
                                : "Resend OTP"}
                        </button>
                    </div>

                    <button
                        type="submit"
                        className="pcd-otp-primary"
                        disabled={
                            busy ||
                            code.length!==6 ||
                            remaining===0
                        }
                    >
                        {busy ? "Please wait..." : "Verify OTP"}
                    </button>
                </form>
            )}

            {message && (
                <p className="pcd-otp-message" role="status">
                    {message}
                </p>
            )}

            <p className="pcd-otp-note">
                Verification does not enable notifications.
                You can enable them separately after verification.
            </p>
        </dialog>
    );
}