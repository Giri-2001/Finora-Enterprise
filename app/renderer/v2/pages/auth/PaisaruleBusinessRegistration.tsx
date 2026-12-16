import {
  finoraSuccess,
  finoraError,
  finoraWarning
} from "../../components/common/dialog/finoraDialog.service";
import { usePaisaruleUsernameAvailability } from "./usePaisaruleUsernameAvailability";
import { useRef, useState } from "react";
import {
  createRegistrationIntent,
  sendRegistrationOtp,
  verifyRegistrationOtp,
  submitAutomaticRegistration,
  submitRegistration
} from "./paisaruleRegistrationLocalClient";
import type {
  RegistrationSession
} from "./paisaruleRegistrationLocalClient";
import type { FormEvent } from "react";
import "./PaisaruleBusinessRegistration.css";

export type RegistrationTheme =
  | "imperial-gold"
  | "royal-navy"
  | "amethyst"
  | "emerald"
  | "obsidian";

type VerificationMethod = "gmail" | "whatsapp";

type BusinessForm = {
  businessName: string;
  branchArea: string;
  ownerName: string;
  gmail: string;
  whatsapp: string;
  username: string;
};

type Props = {
  theme: RegistrationTheme;
  onThemeChange: (theme: RegistrationTheme) => void;
  onBack: () => void;
  onContinueToSubscription?: () => void;
};

const THEMES: Array<{
  id: RegistrationTheme;
  label: string;
  color: string;
}> = [
  { id: "imperial-gold", label: "Imperial Gold", color: "#c59a3b" },
  { id: "royal-navy", label: "Royal Navy", color: "#3575d5" },
  { id: "amethyst", label: "Amethyst", color: "#9858cf" },
  { id: "emerald", label: "Emerald", color: "#15966f" },
  { id: "obsidian", label: "Obsidian", color: "#555b66" },
];

const INITIAL: BusinessForm = {
  businessName: "",
  branchArea: "",
  ownerName: "",
  gmail: "",
  whatsapp: "",
  username: "",
};

export default function PaisaruleBusinessRegistration({
  theme,
  onThemeChange,
  onBack,
  onContinueToSubscription,
}: Props) {
  const [form, setForm] = useState<BusinessForm>(INITIAL);
  // PAISARULE_D518_R193_PASSWORD_UI
  // In-memory credentials; never included in BusinessForm fingerprint.
  // Keep disabled until automatic submit and success UX are integrated.
  const automaticRegistrationUiEnabled = false;

  const [ownerCredentials, setOwnerCredentials] = useState({
    password: "",
    confirmPassword: ""
  });
  const [verification, setVerification] =
    useState<VerificationMethod>("gmail");
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState("");

  // PAISARULE_REGISTRATION_SUCCESS_R19A3
  const [showSuccessPopup, setShowSuccessPopup] = useState(false);

  const [completedRegistration, setCompletedRegistration] =
    useState<{
      reference: string | null;
      businessName: string;
      branchArea: string;
      username: string;
      gmail: string;
    } | null>(null);

  const successAccent =
    THEMES.find((item) => item.id === theme)?.color ?? "#c59a3b";

  const resetForNewRegistration = () => {
    if (operationLock.current) return;
    if (finalSubmitAttempted.current && registrationStage !== "complete") return;
    finalSubmitAttempted.current = false;

    invalidateRegistration();
    setForm({ ...INITIAL });
    setOwnerCredentials({
      password: "",
      confirmPassword: ""
    });
    setVerification("gmail");
    setAccepted(false);
    setMessage("");
    setCompletedRegistration(null);
    setShowSuccessPopup(false);
  };

  const copyApplicationReference = async () => {
    const reference = completedRegistration?.reference;
    if (!reference) return;

    try {
      await navigator.clipboard.writeText(reference);
      setMessage("");
      void finoraSuccess(
        "Your application reference has been copied successfully.",
        {
          heading: "Reference Copied Successfully",
          confirmLabel: "OK"
        }
      );
    } catch {
      setMessage("Copy unavailable. Select and copy the reference.");
    }
  };
  const usernameAvailability = usePaisaruleUsernameAvailability(form.username);

  /* PAISARULE_D169_AUTO_API */
  const [apiBase] = useState<string>(() => {
    if (typeof window === "undefined") return "";

    const host = window.location.hostname.toLowerCase();

    if (
      window.location.origin === "https://paisarule.com"
    ) {
      return window.location.origin;
    }

    if (
      import.meta.env.DEV &&
      window.location.protocol === "http:" &&
      (host === "localhost" ||
       host === "127.0.0.1")
    ) {
      return "http://127.0.0.1:55439";
    }

    return "";
  });
  const [otpCode, setOtpCode] = useState("");
  const [registrationStage, setRegistrationStage] =
    useState<"form" | "otp" | "verified" | "complete">("form");
  const [registrationBusy, setRegistrationBusy] = useState(false);

  const registrationSession = useRef<RegistrationSession | null>(null);
  const registrationFingerprint = useRef("");
  const registrationRevision = useRef(0);
  const operationLock = useRef(false);
  const finalSubmitAttempted = useRef(false);

  const fingerprint = () =>
    JSON.stringify({
      ...form,
      gmail: form.gmail.trim().toLowerCase()
    });

  const invalidateRegistration = () => {
    registrationRevision.current += 1;
    registrationSession.current = null;
    registrationFingerprint.current = "";
    setOtpCode("");
    setRegistrationStage("form");
  };

  const update = (key: keyof BusinessForm, value: string) => {
    if (operationLock.current || finalSubmitAttempted.current) return;
    invalidateRegistration();
    setForm((previous) => ({ ...previous, [key]: value }));
    setMessage("");
  };

  const usernameFormatValid =
    /^[a-z][a-z0-9._]{3,23}$/.test(form.username);

  const gmailFormatValid =
    /^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(form.gmail.trim());

  const whatsappValid = /^[6-9][0-9]{9}$/.test(form.whatsapp);

  function showRegistrationValidation(message: string): void {
    setMessage(message);

    void finoraWarning(message, {
      heading: "Please Check Your Details",
      confirmLabel: "OK"
    });
  }
  async function submitPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (operationLock.current || registrationStage === "complete") {
      return;
    }

    if (!form.businessName.trim() ||
        !form.branchArea.trim() ||
        !form.ownerName.trim()) {
      showRegistrationValidation("Complete all business and owner details.");
      return;
    }

    if (!gmailFormatValid) {
      showRegistrationValidation("Enter a valid main Gmail address.");
      return;
    }

    if (!whatsappValid) {
      showRegistrationValidation("Enter a valid 10-digit Indian WhatsApp number.");
      return;
    }

    if (!usernameFormatValid) {
      showRegistrationValidation("Username must have 4-24 valid characters.");
      return;
    }

    if (!accepted) {
      showRegistrationValidation("Please accept the Terms and Privacy Policy.");
      return;
    }

    if (verification !== "gmail") {
      showRegistrationValidation("OTP is available through Gmail only.");
      return;
    }

    if (!apiBase.trim()) {
      showRegistrationValidation("Registration service is temporarily unavailable. Please try again later.");
      return;
    }

    if (registrationStage === "otp") {
      showRegistrationValidation("Enter the Gmail OTP and select Verify OTP.");
      return;
    }

    const revision = registrationRevision.current;
    const currentFingerprint = fingerprint();

    operationLock.current = true;
    setRegistrationBusy(true);
    setMessage("");

    try {
      if (registrationStage === "verified") {
        // PAISARULE_D518_R195_F1_AUTOMATIC_SUBMIT
        if (automaticRegistrationUiEnabled) {
          const pwd = ownerCredentials.password;
          const confirmation = ownerCredentials.confirmPassword;

          if (
            pwd.length < 12 ||
            pwd.length > 128 ||
            new TextEncoder().encode(pwd).length > 256
          ) {
            throw new Error("PASSWORD_POLICY_INVALID");
          }

          if (pwd !== confirmation) {
            throw new Error("PASSWORD_CONFIRMATION_MISMATCH");
          }
        }

        const session = registrationSession.current;

        if (!session ||
            registrationFingerprint.current !== currentFingerprint) {
          throw new Error("REGISTRATION_SESSION_CHANGED");
        }

        if (!automaticRegistrationUiEnabled) {
          finalSubmitAttempted.current = true;
        }

        const result = automaticRegistrationUiEnabled
          ? await submitAutomaticRegistration(
              apiBase.trim(),
              session,
              {
                businessName: form.businessName.trim(),
                branchArea: form.branchArea.trim(),
                ownerName: form.ownerName.trim(),
                whatsapp: form.whatsapp,
                username: form.username
              },
              ownerCredentials.password,
              ownerCredentials.confirmPassword
            )
          : await submitRegistration(
          apiBase.trim(),
          session,
          {
            businessName: form.businessName.trim(),
            branchArea: form.branchArea.trim(),
            ownerName: form.ownerName.trim(),
            whatsapp: form.whatsapp,
            username: form.username
          }
        );

        if (registrationRevision.current !== revision) {
          throw new Error("REGISTRATION_FORM_CHANGED");
        }

        if (
          automaticRegistrationUiEnabled
            ? (
                result.status !== "SELF_REGISTERED" ||
                result.accessStatus !== "LOCKED"
              )
            : result.status !== "PENDING"
        ) {
          throw new Error("REGISTRATION_NOT_CONFIRMED");
        }

        const referenceFields = [
          result.applicationNumber,
          result.applicationId,
          (result.registrationApplicationId ?? result.registrationIntentId)
        ];

        const reference =
          referenceFields.find(
            (value): value is string =>
              typeof value === "string" &&
              value.trim().length > 0
          ) ?? null;

        registrationSession.current = null;

        // PAISARULE_D518_R197_SUCCESS
        // Clear form credentials only after server-confirmed success.
        setOwnerCredentials({
          password: "",
          confirmPassword: ""
        });

        setCompletedRegistration({
          reference,
          businessName: form.businessName.trim(),
          branchArea: form.branchArea.trim(),
          username: form.username,
          gmail: form.gmail.trim().toLowerCase()
        });

        setRegistrationStage("complete");
        setMessage("");
        setShowSuccessPopup(false);

        void finoraSuccess(
          automaticRegistrationUiEnabled
            ? "Your PAISARULE business account has been created successfully. Continue to Subscription to activate your business workspace."
            : "Your PAISARULE registration has been received successfully. Your application is pending approval. We aim to complete the approval process within 24 hours. After approval, please check your Gmail for your secure password setup link.",
          {
            heading: automaticRegistrationUiEnabled ? "Business Registered Successfully" : "Registration Submitted Successfully",
            confirmLabel: "OK, Thank You"
          }
        );
        return;
      }

      const session = await createRegistrationIntent(
        apiBase.trim(),
        form.gmail
      );

      if (registrationRevision.current !== revision) {
        throw new Error("REGISTRATION_FORM_CHANGED");
      }

      registrationSession.current = session;
      registrationFingerprint.current = currentFingerprint;

      const sentSession = await sendRegistrationOtp(
        apiBase.trim(),
        session
      );

      if (registrationRevision.current !== revision) {
        throw new Error("REGISTRATION_FORM_CHANGED");
      }

      registrationSession.current = sentSession;
      setRegistrationStage("otp");
      setMessage("");
      void finoraSuccess(
        "A 6-digit verification code has been sent to your Gmail. Enter the code to continue. Valid for 10 minutes.",
        {
          heading: "Verification Code Sent",
          confirmLabel: "OK"
        }
      );
    } catch (error) {
      const reason = error instanceof Error
        ? error.message
        : "REGISTRATION_SERVICE_UNAVAILABLE";

      setMessage(reason);

      void finoraError(
        registrationStage === "verified"
          ? "Your registration may already have been saved. Retry using the same verified details. If your session has expired, contact support before starting a new application."
          : "This verification step could not be completed. Please check your details and try again.",
        {
          heading: registrationStage === "verified" ? "Registration Confirmation Unavailable" : "Verification Not Completed",
          confirmLabel: "OK"
        }
      );

      if (registrationStage === "form" &&
          registrationRevision.current === revision) {
        registrationSession.current = null;
        registrationFingerprint.current = "";
      }
    } finally {
      operationLock.current = false;
      setRegistrationBusy(false);
    }
  }

  async function verifyGmailOtp() {
    if (operationLock.current || registrationStage !== "otp") {
      return;
    }

    const session = registrationSession.current;

    if (!session ||
        registrationFingerprint.current !== fingerprint()) {
      showRegistrationValidation("Registration details changed. Start again.");
      invalidateRegistration();
      return;
    }

    if (!/^[0-9]{6}$/.test(otpCode)) {
      showRegistrationValidation("Enter the 6-digit Gmail OTP.");
      return;
    }

    const revision = registrationRevision.current;

    operationLock.current = true;
    setRegistrationBusy(true);
    setMessage("");

    try {
      await verifyRegistrationOtp(
        apiBase.trim(),
        session,
        otpCode
      );

      if (registrationRevision.current !== revision) {
        throw new Error("REGISTRATION_FORM_CHANGED");
      }

      setOtpCode("");
      setRegistrationStage("verified");
      setMessage("");
      void finoraSuccess(
        "Your Gmail has been verified successfully. Select Submit Registration to complete your application.",
        {
          heading: "Gmail Verified Successfully",
          confirmLabel: "Continue"
        }
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "OTP_VERIFICATION_FAILED"
      );

      void finoraError(
        "Gmail verification failed. Check your OTP and try again. If the code has expired, start a new verification.",
        {
          heading: "Gmail Verification Failed",
          confirmLabel: "OK"
        }
      );
    } finally {
      setOtpCode("");
      operationLock.current = false;
      setRegistrationBusy(false);
    }
  }

  return (
    <section className="pr-registration" aria-label="Business registration">
      <header className="pr-registration-header">
        <button disabled={registrationBusy || (finalSubmitAttempted.current && registrationStage !== "complete")}
          type="button"
          className="pr-registration-back"
          onClick={onBack}
        >
          <span aria-hidden="true">←</span> Back to Login
        </button>

        <div className="pr-registration-themes" aria-label="Select theme">
          {THEMES.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              aria-pressed={theme === item.id}
              className={
                "pr-registration-theme" +
                (theme === item.id ? " is-active" : "")
              }
              style={{ backgroundColor: item.color }}
              onClick={() => onThemeChange(item.id)}
            />
          ))}
        </div>
      </header>

      <div className="pr-registration-heading">
        <span className="pr-registration-eyebrow">
          PAISARULE · SECURE BUSINESS ONBOARDING
        </span>
        <h1>Create Business Account</h1>
        <p>
          Register your office branch with essential details.
          Complete your business profile and upload branch photos
          later in Settings.
        </p>
      </div>

      <form onSubmit={submitPreview} className="pr-registration-form">
        <fieldset
          disabled={registrationStage === "complete"}
          className="pr-registration-fields-lock"
        >
        <div className="pr-registration-section-heading">
          <span className="pr-registration-step">01</span>
          <div>
            <h2>Business Information</h2>
            <p>Tell us about your business and office location.</p>
          </div>
        </div>

        {/* PAISARULE_D163_R3 */}
<div className="pr-registration-grid pr-registration-grid--business">
          <label className="pr-registration-field">
            <span>Business Name *</span>
            <input disabled={registrationBusy || finalSubmitAttempted.current}
              value={form.businessName}
              onChange={(event) =>
                update("businessName", event.target.value)
              }
              placeholder="Sri Lakshmi Finance"
              autoComplete="organization"
              maxLength={100}
              required
            />
          </label>

          <label className="pr-registration-field">
            <span>Branch Name / Office Area *</span>
            <input disabled={registrationBusy || finalSubmitAttempted.current}
              value={form.branchArea}
              onChange={(event) =>
                update("branchArea", event.target.value)
              }
              placeholder="Piler Branch"
              maxLength={80}
              required
            />
            <small>Example: Piler Branch, Rangannagarigadda Branch</small>
          </label>
        
<label className="pr-registration-field">
            <span>Create Unique Username *</span>
            <input disabled={registrationBusy || finalSubmitAttempted.current}
              value={form.username}
              onChange={(event) =>
                update("username", event.target.value.toLowerCase())
              }
              placeholder="yourbusiness01"
              autoComplete="username"
              minLength={4}
              maxLength={24}
              required
            />
            <small
              className="pr-username-status"
              data-status={
                !form.username.trim()
                  ? "idle"
                  : usernameAvailability.username !== form.username.trim().toLowerCase()
                    ? "checking"
                    : usernameAvailability.status
              }
              aria-live="polite"
              aria-atomic="true"
            >
              {form.username.trim() &&
                usernameAvailability.username === form.username.trim().toLowerCase() &&
                (usernameAvailability.status === "available" ||
                  usernameAvailability.status === "taken") && (
                  <svg
                    className="pr-username-status-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    {usernameAvailability.status === "available"
                      ? <path d="m8 12 3 3 5-6" />
                      : <path d="m9 9 6 6m0-6-6 6" />}
                  </svg>
                )}
              <span>
                {!form.username.trim()
                  ? "Enter 4-24 characters"
                  : usernameAvailability.username !== form.username.trim().toLowerCase()
                    ? "Checking availability..."
                    : usernameAvailability.status === "available"
                      ? "Username is available"
                      : usernameAvailability.status === "taken"
                        ? "Username is not available. Choose another."
                        : usernameAvailability.status === "invalid"
                          ? "Use 4-24 characters: a-z, 0-9, dot or underscore; start with a letter"
                          : usernameAvailability.status === "unavailable"
                            ? "Unable to verify. Please try again."
                            : "Checking availability..."}
              </span>
            </small>
          </label>
</div>

        <div className="pr-registration-section-heading">
          <span className="pr-registration-step">02</span>
          <div>
            <h2>Owner Contact Details</h2>
            <p>Provide your main Gmail and genuine WhatsApp number.</p>
          </div>
        </div>

        <div className="pr-registration-grid">
          <label className="pr-registration-field">
            <span>Owner Full Name *</span>
            <input disabled={registrationBusy || finalSubmitAttempted.current}
              value={form.ownerName}
              onChange={(event) =>
                update("ownerName", event.target.value)
              }
              placeholder="Full name as per official ID"
              autoComplete="name"
              maxLength={100}
              required
            />
          </label>

          <label className="pr-registration-field">
            <span>Main Gmail Address *</span>
            <input disabled={registrationBusy || finalSubmitAttempted.current}
              type="email"
              value={form.gmail}
              onChange={(event) =>
                update("gmail", event.target.value)
              }
              placeholder="yourname@gmail.com"
              autoComplete="email"
              maxLength={254}
              required
            />
          </label>

          <label className="pr-registration-field">
            <span>Main WhatsApp Number *</span>
            <div className="pr-registration-phone">
              <span>+91</span>
              <input disabled={registrationBusy || finalSubmitAttempted.current}
                type="tel"
                inputMode="numeric"
                value={form.whatsapp}
                onChange={(event) =>
                  update(
                    "whatsapp",
                    event.target.value.replace(/\D/g, "").slice(0, 10)
                  )
                }
                placeholder="10-digit mobile number"
                autoComplete="tel-national"
                required
              />
            </div>
          </label>

          {automaticRegistrationUiEnabled && (
            <div className="pr-registration-grid">
              <label className="pr-registration-field">
                <span>Create Password *</span>
                <input
                  type="password"
                  value={ownerCredentials.password}
                  onChange={(event) =>
                    setOwnerCredentials((previous) => ({
                      ...previous,
                      password: event.target.value
                    }))
                  }
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  disabled={registrationBusy}
                  required
                />
                <small>
                  Use 12-128 characters. Password is required for Owner Login.
                </small>
              </label>

              <label className="pr-registration-field">
                <span>Confirm Password *</span>
                <input
                  type="password"
                  value={ownerCredentials.confirmPassword}
                  onChange={(event) =>
                    setOwnerCredentials((previous) => ({
                      ...previous,
                      confirmPassword: event.target.value
                    }))
                  }
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  disabled={registrationBusy}
                  required
                />
              </label>
            </div>
          )}
          <fieldset className="pr-registration-verify">
            <legend>Choose Mandatory OTP Verification *</legend>
            <label>
              <input disabled={registrationBusy || finalSubmitAttempted.current}
                type="radio"
                name="verification"
                value="gmail"
                checked={verification === "gmail"}
                onChange={() => setVerification("gmail")}
              />
              <span>Gmail OTP</span>
            </label>
            <label>
              <input
                type="radio"
                name="verification"
                value="whatsapp"
                  disabled
                checked={verification === "whatsapp"}
                  
                onChange={() => setVerification("whatsapp")}
              />
              <span>WhatsApp OTP (Coming Soon)</span>
            </label>
            <small>
              An OTP must be verified before registration can be submitted.
              Gmail OTP verification is required to complete registration.
            </small>
          </fieldset>
        </div>

        <label className="pr-registration-consent">
          <input disabled={registrationBusy || finalSubmitAttempted.current}
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
          />
          <span>
            I confirm the details are accurate, consent to verification,
            and agree to the Terms and Privacy Policy.
          </span>
        </label>

                

        {registrationStage === "otp" && (
          <div className="pr-registration-security">
            <strong>Gmail OTP Verification</strong>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              aria-label="Six-digit Gmail OTP"
              placeholder="Enter 6-digit OTP"
              value={otpCode}
              onChange={(event) =>
                setOtpCode(event.target.value.replace(/[^0-9]/g, ""))
              }
              disabled={registrationBusy}
            />
            <button
              type="button"
              onClick={verifyGmailOtp}
              disabled={registrationBusy || otpCode.length !== 6}
            >
              {registrationBusy ? "Verifying..." : "Verify Gmail OTP"}
            </button>
          </div>
        )}

        {registrationStage === "verified" && (
          <p role="status">
            Gmail verified. Registration is ready for submission.
          </p>
        )}

        <button
          className="pr-registration-submit"
          type="submit"
          disabled={registrationBusy ||
                    registrationStage === "complete"}
        >
          {registrationStage === "verified" ? "Submit Registration" : registrationStage === "otp" ? "Waiting for Gmail OTP" : registrationStage === "complete" ? "Registration Submitted" : registrationBusy ? "Processing..." : "Send Gmail OTP"} <span aria-hidden="true">→</span>
        </button>

        {message && (
          <p className="pr-registration-message" role="status">
            {message}
          </p>
        )}
        </fieldset>
      </form>

      {registrationStage === "complete" && completedRegistration && (
        <div
          className="pr-registration-success-card"
          style={{ borderTopColor: successAccent }}
          role="status"
        >
          <div className="pr-registration-success-mark">
            Registration received
          </div>
          <h2>{automaticRegistrationUiEnabled ? "Business Registered Successfully" : "Registration Submitted Successfully"}</h2>
          <p>
            {automaticRegistrationUiEnabled ? "Your business has been registered. Subscription access is locked until activation." : "Your application is awaiting review."}
            Keep your registration details for reference.
          </p>

          <dl className="pr-registration-success-details">
            <div>
              <dt>{automaticRegistrationUiEnabled ? "Registration Status" : "Approval Status"}</dt>
              <dd>{automaticRegistrationUiEnabled ? "SELF_REGISTERED" : "PENDING"}</dd>
            </div>
            <div>
              <dt>Application Reference</dt>
              <dd className="pr-registration-reference">
                {completedRegistration.reference ??
                  "Not provided by server"}
              </dd>
            </div>
            <div>
              <dt>Business</dt>
              <dd>{completedRegistration.businessName}</dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>{completedRegistration.branchArea}</dd>
            </div>
            <div>
              <dt>Username</dt>
              <dd>{completedRegistration.username}</dd>
            </div>
            <div>
              <dt>Verified Gmail</dt>
              <dd>{completedRegistration.gmail}</dd>
            </div>
          </dl>

          <div className="pr-registration-success-actions">
            {/* PAISARULE_D518_R201_F1_SUBSCRIPTION_CALLBACK */}
            {automaticRegistrationUiEnabled &&
              onContinueToSubscription && (
                <button
                  type="button"
                  onClick={onContinueToSubscription}
                  className="pr-registration-success-primary"
                  style={{ backgroundColor: successAccent }}
                >
                  Continue to Subscription
                </button>
              )}
            {completedRegistration.reference && (
              <button type="button"
                onClick={copyApplicationReference}
                className="pr-registration-success-secondary">
                Copy Reference
              </button>
            )}
            <button type="button"
              onClick={onBack}
              className="pr-registration-success-primary"
              style={{ backgroundColor: successAccent }}>
              Back to Login
            </button>
            <button type="button"
              onClick={resetForNewRegistration}
              className="pr-registration-success-secondary">
              New Registration
            </button>
          </div>
        </div>
      )}

      {showSuccessPopup && completedRegistration && (
        <div
          className="pr-registration-success-backdrop"
          role="presentation"
        >
          <div
            className="pr-registration-success-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pr-registration-success-title"
            style={{ borderTopColor: successAccent }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setShowSuccessPopup(false);
              }
            }}
          >
            <div
              className="pr-registration-success-icon"
              style={{ backgroundColor: successAccent }}
              aria-hidden="true"
            >
              &#10003;
            </div>

            <div className="pr-registration-success-brand">
              PAISARULE
            </div>

            <h2 id="pr-registration-success-title">
              Registration Successful
            </h2>

            <p>
              Your business registration was submitted successfully.
            </p>

            <div className="pr-registration-success-status">
              Approval Status: <strong>PENDING</strong>
            </div>

            <div className="pr-registration-success-modal-reference">
              <span>Application Reference</span>
              <strong>
                {completedRegistration.reference ??
                  "Not provided by server"}
              </strong>
            </div>

            <p className="pr-registration-success-note">
              Username: {completedRegistration.username}
            </p>

            <div className="pr-registration-success-actions">
              {completedRegistration.reference && (
                <button type="button"
                  onClick={copyApplicationReference}
                  className="pr-registration-success-secondary">
                  Copy Reference
                </button>
              )}
              <button type="button"
                onClick={onBack}
                className="pr-registration-success-primary"
                style={{ backgroundColor: successAccent }}>
                Back to Login
              </button>
              <button type="button"
                onClick={() => setShowSuccessPopup(false)}
                className="pr-registration-success-secondary"
                autoFocus>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}