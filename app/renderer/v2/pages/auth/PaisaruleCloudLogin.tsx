import {
  getWebsiteRemoteBridge
} from "./paisaruleBrowserRemoteLogout.R198V26M";

import { useEffect, useRef, useState } from "react";
import {
  loginCloudOwner,
  recoverCloudOwner,
  type OwnerCloudSession,
} from "./paisaruleOwnerAuthClient.D521";
import { lazy, Suspense } from "react";

import {
  readOwnerAccessRestriction,
  ownerAccessMessage,
  ownerAccessPopup
} from "./paisaruleOwnerAccessNotice.T2";

const BUSINESS_REGISTRATION_BUTTON_ENABLED = false;

const PaisaruleBusinessRegistration = lazy(
  () => import("./PaisaruleBusinessRegistration")
);
const PaisaruleCloudPasswordRecovery = lazy(
  () => import("./PaisaruleCloudPasswordRecovery.D521")
);
import type { CSSProperties, FormEvent } from "react";
import "./PaisaruleCloudLogin.css";
import { useTheme } from "../../themes/hooks/useTheme";
import { getLoginTheme } from "./Login.styles";
import paisaruleBrandIcon from "../../app/assets/paisarule_web_ui_brand.R199.png";

type CloudTheme =
  | "imperial-gold"
  | "royal-navy"
  | "amethyst"
  | "emerald"
  | "obsidian";

const THEMES: {
  id: CloudTheme;
  label: string;
  color: string;
}[] = [
  { id: "imperial-gold", label: "Imperial Gold", color: "#D49A08" },
  { id: "royal-navy", label: "Royal Navy", color: "#2875E4" },
  { id: "amethyst", label: "Amethyst", color: "#9352E8" },
  { id: "emerald", label: "Emerald", color: "#00A781" },
  { id: "obsidian", label: "Obsidian", color: "#626876" },
];

type CloudLoginProps = {
  showReleaseDownloads?: boolean;
  sessionRecovery?: "CHECKING" | "NONE" | "ACTIVE" | "UNAVAILABLE";
  onRetrySession?: () => void;
  enabled?: boolean;
  onAuthenticated?: (
    session: OwnerCloudSession
  ) => void;
};

export default function PaisaruleCloudLogin({
  showReleaseDownloads = false,
  enabled = false,
  sessionRecovery = "NONE",
  onRetrySession,
  onAuthenticated,
}: CloudLoginProps = {}) {

  // PAISARULE R199S33:
  // Warm code only after the login screen mounts.
  // Never create or authorize an Owner session.
  useEffect(() => {
    if (sessionRecovery !== "NONE") return;

    void import("./PaisaruleCloudReception.D521")
      .catch(() => {
        // Normal authenticated navigation remains available.
      });
  }, [sessionRecovery]);

  const loginInFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const { setTheme: setGlobalTheme } = useTheme();
  const [theme, setTheme] = useState<CloudTheme>("imperial-gold");
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(false);

  // PAISARULE_R198U1_SAVED_ACCOUNTS_UI

  type SavedAccount = {
    id: string;
    ownerId: string;
    branchId: string;
    username: string;
    branchLabel: string;
    savedAt: string;
  };

  type SavedBridge = {
    list: () => Promise<unknown>;
    rememberAndLogin: (input: {
      username: string;
      password: string;
      consent: true;
    }) => Promise<unknown>;
    loginSaved: (id: string) => Promise<unknown>;
    remove: (id: string) => Promise<unknown>;
  };

  function getSavedBridge(): SavedBridge | null {

    if (
      !(
        (
          window.location.protocol === "paisarule-app:" &&
          window.location.hostname === "app"
        ) ||
        (
          window.location.protocol === "https:" &&
          window.location.hostname === "localhost" &&
          window.location.origin === "https://localhost"
        )
      ) ||
      window.location.port !== "" ||
      window.top !== window ||
      !window.isSecureContext
    ) {
      return null;
    }

    const bridge = (
      window as unknown as {
        paisaruleNativeSavedAccounts?: SavedBridge;
      }
    ).paisaruleNativeSavedAccounts;

    if (
      !bridge ||
      typeof bridge.list !== "function" ||
      typeof bridge.rememberAndLogin !== "function" ||
      typeof bridge.loginSaved !== "function" ||
      typeof bridge.remove !== "function"
    ) {
      return null;
    }

    return bridge;
  }

  const savedBridge = getSavedBridge();

  const [savedAccounts, setSavedAccounts] =
    useState<SavedAccount[]>([]);

  const [selectedSavedId, setSelectedSavedId] =
    useState("");

  const [savedBusy, setSavedBusy] =
    useState(false);

  const [savedNotice, setSavedNotice] =
    useState("");

  const savedOperation = useRef(false);

  const [removalPopup, setRemovalPopup] =
    useState<"CONFIRM" | "SUCCESS" | "ERROR" | null>(null);

  const [removalError, setRemovalError] = useState("");

  const removalAccountId = useRef("");

  const removalDialogRef =
    useRef<HTMLDialogElement>(null);

  const removalFocusRef =
    useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = removalDialogRef.current;

    if (!dialog) return;

    if (removalPopup) {

      if (!dialog.open) {

        removalFocusRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;

        dialog.showModal();
      }

    } else if (dialog.open) {

      dialog.close();

      const previous = removalFocusRef.current;

      if (previous?.isConnected) {
        previous.focus();
      } else {
        document.getElementById("pr-cloud-identity")?.focus();
      }

      removalFocusRef.current = null;
    }

  }, [removalPopup]);

  function closeRemovalPopup() {

    if (savedOperation.current) return;

    removalAccountId.current = "";

    setRemovalPopup(null);
    setRemovalError("");
    setSavedNotice("");
  }


  const selectedSavedAccount =
    savedAccounts.find(
      account => account.id === selectedSavedId
    );

  function parseSavedList(
    input: unknown
  ): SavedAccount[] | null {

    if (!input || typeof input !== "object") {
      return null;
    }

    const data = input as Record<string, unknown>;

    if (
      data.success !== true ||
      data.status !== "SAVED_ACCOUNTS_READY" ||
      !Array.isArray(data.accounts) ||
      data.accounts.length > 100
    ) {
      return null;
    }

    const uuid =
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

    const records: SavedAccount[] = [];
    const seen = new Set<string>();

    for (const entry of data.accounts) {

      if (
        !entry ||
        typeof entry !== "object" ||
        typeof entry.id !== "string" ||
        !/^[a-f0-9]{64}$/.test(entry.id) ||
        seen.has(entry.id) ||
        typeof entry.ownerId !== "string" ||
        !uuid.test(entry.ownerId) ||
        typeof entry.branchId !== "string" ||
        !uuid.test(entry.branchId) ||
        typeof entry.username !== "string" ||
        !/^[a-z0-9._]{3,64}$/.test(entry.username) ||
        typeof entry.branchLabel !== "string" ||
        entry.branchLabel.length < 1 ||
        entry.branchLabel.length > 256 ||
        typeof entry.savedAt !== "string" ||
        !Number.isFinite(Date.parse(entry.savedAt))
      ) {
        return null;
      }

      seen.add(entry.id);

      records.push({
        id:entry.id,
        ownerId:entry.ownerId,
        branchId:entry.branchId,
        username:entry.username,
        branchLabel:entry.branchLabel,
        savedAt:entry.savedAt
      });
    }

    return records;
  }

  useEffect(() => {

    const bridge = getSavedBridge();

    if (
      !bridge ||
      sessionRecovery !== "NONE"
    ) {
      return;
    }

    let cancelled = false;

    setSavedBusy(true);

    void bridge.list()
      .then(result => {

        if (cancelled) return;

        const accounts =
          parseSavedList(result);

        if (!accounts) {

          setSavedNotice(
            "Saved accounts unavailable. Enter your credentials manually."
          );

          return;
        }

        setSavedAccounts(accounts);
        setSavedNotice("");
      })
      .catch(() => {

        if (!cancelled) {
          setSavedNotice(
            "Saved accounts unavailable. Manual sign-in is available."
          );
        }
      })
      .finally(() => {

        if (!cancelled) {
          setSavedBusy(false);
        }
      });

    return () => {
      cancelled = true;
    };

  }, [sessionRecovery]);

  function selectSavedAccount(id: string) {

    if (
      loginInFlight.current ||
      submitting ||
      savedOperation.current ||
      sessionRecovery !== "NONE"
    ) {
      return;
    }

    const account =
      savedAccounts.find(item => item.id === id);

    setSelectedSavedId(account?.id || "");
    setIdentity(account?.username || "");
    setPassword("");
    setVisible(false);
    setRemember(false);
    setSavedNotice("");
  }

  async function removeSelectedSavedAccount(confirmed = false) {

    const bridge = getSavedBridge();
    const account = selectedSavedAccount;

    if (
      !bridge ||
      !account ||
      savedBusy ||
      submitting ||
      loginInFlight.current ||
      savedOperation.current ||
      sessionRecovery !== "NONE"
    ) {
      return;
    }

    if (!confirmed) {

      removalAccountId.current = account.id;

      setSavedNotice("");
      setRemovalError("");
      setRemovalPopup("CONFIRM");

      return;
    }

    if (
      removalPopup !== "CONFIRM" ||
      removalAccountId.current !== account.id
    ) {
      return;
    }


    savedOperation.current = true;
    setSavedBusy(true);

    try {

      const response = await bridge.remove(
        account.id
      );

      const data = response as
        Record<string, unknown> | null;

      if (
        data?.success === true &&
        data.status === "SAVED_ACCOUNT_REMOVED"
      ) {

        setSavedAccounts(previous =>
          previous.filter(
            entry => entry.id !== account.id
          )
        );

        setSelectedSavedId("");
        setIdentity("");
        setPassword("");
        setRemember(false);

        setSavedNotice("");
        removalAccountId.current = "";
        setRemovalPopup("SUCCESS");

      } else {

        setSavedNotice("");
        setRemovalError("Unable to remove the saved account. Please try again.");
        setRemovalPopup("ERROR");
      }

    } catch {

      setSavedNotice("");
      setRemovalError("Saved accounts are temporarily unavailable. Please try again.");
      setRemovalPopup("ERROR");

    } finally {

      savedOperation.current = false;
      setSavedBusy(false);
    }
  }

  async function submitOwnerLogin():
    Promise<Awaited<ReturnType<typeof loginCloudOwner>>> {

    const bridge = getSavedBridge();

    if (
      !bridge ||
      (!selectedSavedAccount && !remember)
    ) {
      return loginCloudOwner(
        identity,
        password
      );
    }

    const unavailable = {
      success:false as const,
      status:"OWNER_AUTH_UNAVAILABLE" as const
    };

    const username = selectedSavedAccount
      ? selectedSavedAccount.username
      : identity.trim().toLowerCase();

    if (!/^[a-z0-9._]{3,64}$/.test(username)) {
      return {
        success:false,
        status:"INVALID_CREDENTIALS"
      };
    }

    if (
      !selectedSavedAccount &&
      (
        password.length < 12 ||
        password.length > 128 ||
        new TextEncoder().encode(password).length > 256 ||
        /[\u0000-\u001f\u007f]/.test(password)
      )
    ) {
      return {
        success:false,
        status:"INVALID_CREDENTIALS"
      };
    }

    try {

      const response = selectedSavedAccount

        ? await bridge.loginSaved(
            selectedSavedAccount.id
          )

        : await bridge.rememberAndLogin({
            username,
            password,
            consent:true
          });

      if (
        !response ||
        typeof response !== "object"
      ) {
        return unavailable;
      }

      const data = response as
        Record<string, unknown>;

      if (data.success === false) {

        const restriction =
          readOwnerAccessRestriction(data);

        if (restriction) {
          return restriction;
        }

        if (data.status === "ALREADY_LOGGED_IN") {

          const conflict = {
            success:false as const,
            status:"ALREADY_LOGGED_IN" as const,

            recoveryAvailable:
              !selectedSavedAccount &&
              data.recoveryAvailable === true &&
              typeof data.maskedEmail === "string" &&
              typeof data.recoveryExpiresAt === "string" &&
              Date.parse(data.recoveryExpiresAt) > Date.now(),

            maskedEmail:
              typeof data.maskedEmail === "string"
                ? data.maskedEmail
                : "",

            recoveryExpiresAt:
              typeof data.recoveryExpiresAt === "string"
                ? data.recoveryExpiresAt
                : ""
          };

          if (selectedSavedAccount) {

            setSelectedSavedId("");
            setPassword("");

            setSavedNotice(
              "Enter your password manually to continue secure session recovery."
            );
          }

          return conflict;
        }

        if (data.status === "INVALID_CREDENTIALS") {

          setSelectedSavedId("");
          setPassword("");

          setSavedNotice(
            "Enter your current password to update the saved account."
          );

          return {
            success:false,
            status:"INVALID_CREDENTIALS"
          };
        }

        if (data.status === "RATE_LIMITED") {

          return {
            success:false,
            status:"RATE_LIMITED"
          };
        }

        setSelectedSavedId("");
        setPassword("");

        return unavailable;
      }

      if (
        data.success !== true ||
        ![
          "OWNER_LOGGED_IN",
          "OWNER_SESSION_VALID"
        ].includes(String(data.status)) ||
        data.role !== "OWNER" ||
        data.username !== username ||
        typeof data.binding !== "string" ||
        !/^[a-f0-9]{64}$/.test(data.binding)
      ) {
        return unavailable;
      }

      // Use the existing authoritative session recovery
      // normalizer rather than constructing a session.

      const recovered = await recoverCloudOwner();

      if (recovered.kind !== "ACTIVE") {
        return unavailable;
      }

      const session = recovered.session;

      if (
        session.ownerId !== data.ownerId ||
        session.businessId !== data.businessId ||
        session.branchId !== data.branchId ||
        session.binding !== data.binding
      ) {
        return unavailable;
      }

      if (
        selectedSavedAccount &&
        (
          session.ownerId !== selectedSavedAccount.ownerId ||
          session.branchId !== selectedSavedAccount.branchId
        )
      ) {
        return unavailable;
      }

      if (
        remember &&
        !selectedSavedAccount &&
        data.savedAccountStatus !== "SAVED_ACCOUNT_UPDATED"
      ) {
        setSavedNotice(
          "Signed in securely, but this account could not be saved."
        );
      }

      return session;

    } catch {

      // Never retry authentication automatically.
      return unavailable;
    }
  }
  const [message, setMessage] = useState("");

  // PAISARULE_R198E_REMOTE_LOGOUT_UI

  type RemoteBridge = {
    sendRemoteLogoutOtp: () => Promise<unknown>;
    verifyRemoteLogoutOtp: (code: string) => Promise<unknown>;
    cancelRemoteLogout: () => Promise<unknown>;
    verifySession: () => Promise<unknown>;
  };

  type ConflictInfo = {
    maskedEmail: string;
    recoveryExpiresAt: string;
  };

  const [remoteConflict, setRemoteConflict] =
    useState<ConflictInfo | null>(null);

  const [remoteOtpSent, setRemoteOtpSent] =
    useState(false);

  const [remoteOtp, setRemoteOtp] =
    useState("");

  const [remoteMessage, setRemoteMessage] =
    useState("");

  const [remoteBusy, setRemoteBusy] =
    useState(false);

  const [remoteUncertain, setRemoteUncertain] =
    useState(false);

  const remoteLock = useRef(false);

  // PAISARULE_R198F_REMOTE_SESSION_HANDOFF

  const remoteReplacement = useRef<{
    binding: string;
    ownerId: string;
    businessId: string;
    branchId: string;
  } | null>(null);

  const remoteHandoffCompleted = useRef(false);

  async function completeRemoteHandoff(): Promise<boolean> {
    const expected = remoteReplacement.current;

    if (
      !expected ||
      !getRemoteBridge() ||
      remoteHandoffCompleted.current ||
      typeof onAuthenticated !== "function" ||
      enabled !== true
    ) {
      return false;
    }

    try {
      const recovered = await recoverCloudOwner();

      if (
        recovered.kind !== "ACTIVE" ||
        remoteReplacement.current !== expected
      ) {
        return false;
      }

      const session = recovered.session;

      if (
        session.success !== true ||
        session.role !== "OWNER" ||
        session.binding !== expected.binding ||
        session.ownerId !== expected.ownerId ||
        session.businessId !== expected.businessId ||
        session.branchId !== expected.branchId
      ) {
        return false;
      }

      remoteHandoffCompleted.current = true;

      setPassword("");
      setVisible(false);
      clearRemoteUi();

      onAuthenticated(session);

      return true;
    } catch {
      return false;
    }
  }

  async function retryRemoteHandoff() {
    if (
      remoteLock.current ||
      !remoteReplacement.current ||
      remoteHandoffCompleted.current
    ) return;

    remoteLock.current = true;
    setRemoteBusy(true);

    try {
      const confirmed = await completeRemoteHandoff();

      if (!confirmed) {
        setRemoteMessage(
          "Secure session verification could not be completed. Retry verification without requesting another OTP."
        );
      }
    } finally {
      remoteLock.current = false;
      setRemoteBusy(false);
    }
  }

  function getRemoteBridge(): RemoteBridge | null {

    // Website only. Native bridge checks remain unchanged.
    if (window.location.origin === "https://paisarule.com") {
      return getWebsiteRemoteBridge(async () => {
        const recovered = await recoverCloudOwner();

        if (recovered.kind !== "ACTIVE") {
          return {
            success:false,
            status:"SESSION_INVALID"
          };
        }

        return {
          ...recovered.session,
          status:"OWNER_SESSION_VALID"
        };
      });
    }
    if (
      !(
        (
          window.location.protocol === "paisarule-app:" &&
          window.location.hostname === "app"
        ) ||
        (
          window.location.protocol === "https:" &&
          window.location.hostname === "localhost" &&
          window.location.origin === "https://localhost"
        )
      ) ||
      window.location.port !== "" ||
      window.top !== window ||
      !window.isSecureContext
    ) {
      return null;
    }

    const bridge = (
      window as unknown as {
        paisaruleNativeAuth?: RemoteBridge;
      }
    ).paisaruleNativeAuth;

    if (
      !bridge ||
      typeof bridge.sendRemoteLogoutOtp !== "function" ||
      typeof bridge.verifyRemoteLogoutOtp !== "function" ||
      typeof bridge.cancelRemoteLogout !== "function" ||
      typeof bridge.verifySession !== "function"
    ) {
      return null;
    }

    return bridge;
  }

  function remoteError(value: unknown): string {
    switch (value) {
      case "OTP_INVALID":
        return "Incorrect verification code.";
      case "OTP_EXPIRED":
      case "RECOVERY_INTENT_EXPIRED":
        return "Verification expired. Cancel and sign in again.";
      case "OTP_LOCKED":
        return "Verification is locked. Please try again later.";
      case "OTP_RESEND_COOLDOWN":
      case "RESEND_COOLDOWN":
        return "Please wait before requesting another code.";
      case "RATE_LIMITED":
      case "OTP_RATE_LIMITED":
      case "REMOTE_LOGOUT_RATE_LIMITED":
        return "Too many requests. Please try again later.";
      default:
        return "Secure logout could not be confirmed. Please try again later.";
    }
  }

  function clearRemoteUi() {
    remoteReplacement.current = null;
    setRemoteConflict(null);
    setRemoteOtp("");
    setRemoteOtpSent(false);
    setRemoteMessage("");
    setRemoteUncertain(false);
    setMessage("");
  }

  async function sendRemoteCode() {
    const bridge = getRemoteBridge();

    if (
      !bridge ||
      !remoteConflict ||
      remoteLock.current ||
      remoteUncertain
    ) return;

    if (Date.parse(remoteConflict.recoveryExpiresAt) <= Date.now()) {
      setRemoteMessage("Verification expired. Cancel and sign in again.");
      return;
    }

    remoteLock.current = true;
    setRemoteBusy(true);
    setRemoteMessage("");

    try {
      const raw = await bridge.sendRemoteLogoutOtp();

      const result = raw as Record<string, unknown> | null;

      if (
        result?.success === true &&
        result.status === "OTP_SENT"
      ) {
        setRemoteOtpSent(true);
        setRemoteOtp("");
        setRemoteMessage("Verification code sent to your registered Gmail.");
      } else {
        setRemoteMessage(remoteError(result?.status));
      }
    } catch {
      setRemoteMessage("Verification service is temporarily unavailable.");
    } finally {
      remoteLock.current = false;
      setRemoteBusy(false);
    }
  }

  async function cancelRemoteFlow() {
    if (remoteLock.current || remoteUncertain) return;

    const bridge = getRemoteBridge();

    if (!remoteConflict) {
      clearRemoteUi();
      return;
    }

    if (!bridge) {
      setRemoteMessage("Secure connection unavailable.");
      return;
    }

    remoteLock.current = true;
    setRemoteBusy(true);

    try {
      const result = await bridge.cancelRemoteLogout() as
        Record<string, unknown> | null;

      if (
        result?.success === true &&
        result.status === "RECOVERY_CANCELLED"
      ) {
        clearRemoteUi();
      } else {
        setRemoteMessage("Cancellation could not be confirmed.");
      }
    } catch {
      setRemoteMessage("Cancellation could not be confirmed.");
    } finally {
      remoteLock.current = false;
      setRemoteBusy(false);
    }
  }

  async function confirmRemoteLogout() {
    const bridge = getRemoteBridge();

    if (
      !bridge ||
      !remoteConflict ||
      !remoteOtpSent ||
      remoteLock.current ||
      remoteUncertain ||
      !/^[0-9]{6}$/.test(remoteOtp)
    ) return;

    remoteLock.current = true;
    setRemoteBusy(true);
    setRemoteMessage("");

    try {
      const raw = await bridge.verifyRemoteLogoutOtp(remoteOtp);

      const result = raw as Record<string, unknown> | null;

      if (
        result?.success === true &&
        result.status === "OWNER_LOGGED_IN" &&
        result.previousSessionRevoked === true
      ) {
        // OTP verification alone is not sufficient.
        // Recover and compare the trusted replacement session.

        setRemoteUncertain(true);
        setPassword("");
        setVisible(false);

        const uuid =
          /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

        if (
          typeof result.binding !== "string" ||
          !/^[a-f0-9]{64}$/.test(result.binding) ||
          typeof result.ownerId !== "string" ||
          !uuid.test(result.ownerId) ||
          typeof result.businessId !== "string" ||
          !uuid.test(result.businessId) ||
          typeof result.branchId !== "string" ||
          !uuid.test(result.branchId)
        ) {
          setRemoteMessage(
            "Session replacement could not be verified. Close and reopen PAISARULE to recover your secure session."
          );
          return;
        }

        remoteReplacement.current = {
          binding: result.binding,
          ownerId: result.ownerId,
          businessId: result.businessId,
          branchId: result.branchId
        };

        remoteHandoffCompleted.current = false;

        setRemoteMessage(
          "Previous device signed out. Verifying your secure session..."
        );

        const confirmed = await completeRemoteHandoff();

        if (!confirmed) {
          setRemoteMessage(
            "Previous device signed out. Retry secure session verification to continue."
          );
        }
      } else {
        const retryable = [
          "OTP_INVALID",
          "OTP_EXPIRED",
          "OTP_LOCKED",
          "RECOVERY_INTENT_EXPIRED",
          "RATE_LIMITED",
          "OTP_RATE_LIMITED",
          "REMOTE_LOGOUT_RATE_LIMITED"
        ].includes(String(result?.status));

        if (!retryable) {
          setRemoteUncertain(true);
        }

        setRemoteMessage(remoteError(result?.status));
      }
    } catch {
      setRemoteUncertain(true);
      setRemoteMessage(
        "Logout result could not be confirmed. Verify the secure session before retrying."
      );
    } finally {
      setRemoteOtp("");
      remoteLock.current = false;
      setRemoteBusy(false);
    }
  }

  /* PAISARULE_LOGIN_POPUP_R197E */

  const alreadyLoggedIn =
    message === "Already logged in on another device. Please log out there before signing in.";

  const loginPopup =
    ownerAccessPopup(message) ??
    (alreadyLoggedIn
      ? {
          title: "Already Logged In",
          description: "Your account is active on another device.",
          detail: remoteConflict
            ? "Verify account ownership to log out the previous device."
            : "Please log out from the previous device before signing in.",
          action: remoteConflict ? "Logout" : "OK"
        }
      : message === "Invalid username or password."
      ? {
          title: "Login Unsuccessful!",
          description: "Incorrect username or password.",
          detail: "Please check your login credentials and try again.",
          action: "Try Again"
        }
      : message === "Too many attempts. Please try again later."
      ? {
          title: "Too Many Attempts",
          description: "Too many unsuccessful sign-in attempts.",
          detail: "Please try again later.",
          action: "OK"
        }
      : message === "Secure sign-in is temporarily unavailable." ||
        message === "Secure sign-in could not be completed."
      ? {
          title: "Service Temporarily Unavailable",
          description: message,
          detail: "Please try again later.",
          action: "Try Again"
        }
      : null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(
    () => /^\/business-registration\/?$/.test(window.location.pathname)
  );

  const openBusinessRegistration = () => {
    window.history.pushState(null, "", "/business-registration/");
    setRegistrationOpen(true);
  };

  const closeBusinessRegistration = () => {
    window.history.pushState(null, "", "/");
    setRegistrationOpen(false);
  };

  useEffect(() => {
    const syncRegistrationRoute = () => {
      setRegistrationOpen(
        /^\/business-registration\/?$/.test(window.location.pathname)
      );
    };

    window.addEventListener("popstate", syncRegistrationRoute);

    return () => {
      window.removeEventListener("popstate", syncRegistrationRoute);
    };
  }, []);
  const [connectionStatus, setConnectionStatus] = useState<
    "CHECKING" | "LIVE" | "OFFLINE"
  >("CHECKING");

  useEffect(() => {
    if (sessionRecovery !== "NONE") return;

    let active = true;
    let requestController: AbortController | null = null;
    let requestTimeout: ReturnType<typeof setTimeout> | null = null;

    let lastHealthFinishedAt = -Infinity;

    const checkConnection = async () => {

      // PAISARULE_R88H14R6
      // One health request at a time.
      // Authentication takes priority over background polling.

      if (
        !active ||
        loginInFlight.current ||
        requestController !== null ||
        document.visibilityState !== "visible"
      ) {
        return;
      }

      if (requestTimeout !== null) {
        clearTimeout(requestTimeout);
      }

      const controller = new AbortController();
      requestController = controller;

      setConnectionStatus("CHECKING");

      requestTimeout = setTimeout(() => {
        controller.abort();
      }, 8000);

      try {
        const response = await fetch(
          "https://api.paisarule.com/db-health",
          {
            method: "GET",
            signal: controller.signal,
            cache: "no-store",
            headers: {
              Accept: "application/json",
            },
          }
        );

        const payload = await response.json();

        if (!active || requestController !== controller) {
          return;
        }

        const healthy =
          response.ok &&
          payload?.success === true &&
          payload?.brand === "PAISARULE" &&
          payload?.service === "paisarule-cloud-api" &&
          payload?.database === "CONNECTED" &&
          payload?.status === "READY";

        setConnectionStatus(healthy ? "LIVE" : "OFFLINE");
      } catch {
        if (active && requestController === controller) {
          setConnectionStatus("OFFLINE");
        }
      } finally {
        if (requestController === controller) {

          lastHealthFinishedAt = performance.now();

          requestController = null;
          if (requestTimeout !== null) {
            clearTimeout(requestTimeout);
            requestTimeout = null;
          }
        }
      }
    };

    const refreshIfVisible = () => {

      if (
        active &&
        !loginInFlight.current &&
        requestController === null &&
        document.visibilityState === "visible" &&
        performance.now() - lastHealthFinishedAt >= 3000
      ) {
        void checkConnection();
      }
    };

    void checkConnection();

    const poll = setInterval(refreshIfVisible, 30000);

    document.addEventListener(
      "visibilitychange",
      refreshIfVisible
    );

    window.addEventListener("focus", refreshIfVisible);

    return () => {
      active = false;
      clearInterval(poll);

      document.removeEventListener(
        "visibilitychange",
        refreshIfVisible
      );

      window.removeEventListener(
        "focus",
        refreshIfVisible
      );

      if (requestTimeout !== null) {
        clearTimeout(requestTimeout);
      }

      requestController?.abort();
    };
  }, [sessionRecovery]);

  const active = THEMES.find((item) => item.id === theme)!;

  const palette = getLoginTheme(theme);

  const themeStyle = {
    "--cloud-accent": palette.primary,
    "--cloud-page": palette.background,
    "--cloud-surface": palette.surface,
    "--cloud-surface-soft": palette.surfaceSoft,
    "--cloud-foreground": palette.text,
    "--cloud-foreground-soft": palette.textSoft,
    "--cloud-outline": palette.border,
    "--cloud-swatch": active.color,
  } as CSSProperties;

  async function previewAction(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (sessionRecovery !== "NONE") {
      setMessage("Please complete secure session verification.");
      return;
    }

    if (
      loginInFlight.current ||
      submitting ||
      savedBusy ||
      savedOperation.current
    ) return;

    if (
      enabled !== true ||
      typeof onAuthenticated !== "function"
    ) {

      setMessage(
        "Secure owner sign-in is not available yet."
      );

      return;
    }

    loginInFlight.current = true;
    setSubmitting(true);
    setMessage("");

    try {

      const result = await submitOwnerLogin();

      if (result.success === true) {

        // PAISARULE D521-B81
        // Native browser password manager.
        // Never persist credentials inside PAISARULE.

        if (remember && !getSavedBridge() && window.isSecureContext) {

          try {

            const PasswordCredentialClass = (
              window as unknown as {
                PasswordCredential?: new (
                  data: {
                    id: string;
                    password: string;
                  }
                ) => Credential;
              }
            ).PasswordCredential;

            if (
              typeof PasswordCredentialClass === "function" &&
              navigator.credentials &&
              typeof navigator.credentials.store === "function"
            ) {

              const credential =
                new PasswordCredentialClass({
                  id: identity.trim().toLowerCase(),
                  password
                });

              // Browser-controlled save or update offer.
              // Do not block successful authentication.

              void navigator.credentials
                .store(credential)
                .catch(() => undefined);

            }

          } catch {

            // Unsupported or declined browser storage
            // must never interrupt successful login.

          }

        }


        setPassword("");

        setMessage(
          "Owner login successful."
        );

        onAuthenticated(result);

        return;
      }

      const restriction =
        readOwnerAccessRestriction(result);

      if (restriction) {

        setPassword("");

        setRemoteConflict(null);

        setMessage(ownerAccessMessage(restriction));

        return;
      }

      switch (result.status) {

        case "ALREADY_LOGGED_IN": {
          remoteReplacement.current = null;
          remoteHandoffCompleted.current = false;

          const conflict = result as typeof result & {
            recoveryAvailable?: boolean;
            maskedEmail?: string;
            recoveryExpiresAt?: string;
          };

          setRemoteConflict(
            getRemoteBridge() &&
            conflict.recoveryAvailable === true &&
            typeof conflict.maskedEmail === "string" &&
            typeof conflict.recoveryExpiresAt === "string" &&
            Date.parse(conflict.recoveryExpiresAt) > Date.now()
              ? {
                  maskedEmail: conflict.maskedEmail,
                  recoveryExpiresAt: conflict.recoveryExpiresAt
                }
              : null
          );

          setRemoteOtp("");
          setRemoteOtpSent(false);
          setRemoteMessage("");
          setRemoteUncertain(false);
          setPassword("");

          setMessage(
            "Already logged in on another device. Please log out there before signing in."
          );

          break;
        }

        case "INVALID_CREDENTIALS":

          setMessage(
            "Invalid username or password."
          );

          break;

        case "RATE_LIMITED":

          setMessage(
            "Too many attempts. Please try again later."
          );

          break;

        default:

          setMessage(
            "Secure sign-in is temporarily unavailable."
          );
      }

    } catch {

      setMessage(
        "Secure sign-in could not be completed."
      );

    } finally {

      loginInFlight.current = false;
      setSubmitting(false);
    }
  }

  if (registrationOpen && sessionRecovery === "NONE") {
    return (
      <main
        className={`pr-cloud pr-cloud--${theme}`}
        style={themeStyle}
      >
        <Suspense fallback={<p role="status">Loading...</p>}>
          <PaisaruleBusinessRegistration
          theme={theme}
          onThemeChange={(nextTheme) => {
            setTheme(nextTheme);
            setGlobalTheme(nextTheme);
          }}
          onBack={closeBusinessRegistration}
        />
        </Suspense>
      </main>
    );
  }
  return (
    <main
      className={`pr-cloud pr-cloud--${theme}`}
      style={themeStyle}
    >
      {recoveryOpen && sessionRecovery === "NONE" && (
        <Suspense fallback={<p role="status">Loading...</p>}>
          <PaisaruleCloudPasswordRecovery
          username={identity}
          enabled={enabled}
          onClose={() => setRecoveryOpen(false)}
          onComplete={() => {
            setRecoveryOpen(false);
            setPassword("");
            setVisible(false);
            setMessage("Password changed. Sign in with your new password.");
          }}
        />
        </Suspense>
      )}

      <div className="pr-cloud-container">
        <section className="pr-cloud-brand">
          <div className="pr-cloud-brand-top">
            <img className="pr-cloud-brandmark pr-cloud-logo" src={paisaruleBrandIcon} alt="PAISARULE logo" />
            <span className="pr-cloud-brand-name">PAISARULE</span>
          </div>

          <div className="pr-cloud-brand-content">
            <div className="pr-cloud-eyebrow">
              THE NEXT GENERATION BUSINESS PLATFORM
            </div>

            <h1>
              Your Business.
              <br />
              <span>One Connected Cloud.</span>
            </h1>

            <p>
              Manage your business with confidence.
              A seamless workspace built for your growth.
            </p>

            <div className="pr-cloud-features">
              <span>Secure Access</span>
              <span>Cloud Connected</span>
              <span>Any Device</span>
            </div>
          </div>

          <div className="pr-cloud-brand-footer">
            PAISARULE · Business Management Platform
          </div>
        </section>

        <section className="pr-cloud-login-section"><div className="pr-cloud-auth-wrap">
            <div className="pr-cloud-auth-card">
<div className="pr-cloud-auth-topbar">
            <div className="pr-cloud-theme-picker" aria-label="Theme selection">
              {THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-pressed={theme === item.id}
                  className={
                    "pr-cloud-theme-dot" +
                    (theme === item.id ? " is-active" : "")
                  }
                  style={{ backgroundColor: item.color }}
                  onClick={() => {
                        setTheme(item.id);
                        setGlobalTheme(item.id);
                      }}
                />
              ))}
            </div>

            <div className="pr-cloud-live" data-status={connectionStatus}>
              <span className="pr-cloud-live-dot" />
              {connectionStatus}
            </div>
          </div>
              <img className="pr-cloud-welcome-icon pr-cloud-logo" src={paisaruleBrandIcon} alt="PAISARULE logo" />

              <div className="pr-cloud-heading">
                <h2>Welcome Back</h2>
                <p>Sign in to your business workspace</p>
              </div>

              {sessionRecovery === "UNAVAILABLE" && (
                <div role="status">
                  <p className="pr-cloud-message">
                    Secure connection unavailable. Please retry.
                  </p>
                  <button
                    type="button"
                    className="pr-cloud-text-button"
                    onClick={onRetrySession}
                  >
                    Retry Connection
                  </button>
                </div>
              )}

              <form id="paisarule-owner-login" method="post" autoComplete="on" onSubmit={previewAction}>

                {savedBridge && (
                  <div
                    className="pr-cloud-field"
                    style={{marginBottom:"12px"}}
                  >

                    {savedAccounts.length > 0 && (
                      <>

                        <label htmlFor="pr-saved-owner-account">
                          Saved Accounts
                        </label>

                        <select
                          id="pr-saved-owner-account"
                          value={selectedSavedId}
                          disabled={
                            savedBusy ||
                            submitting ||
                            sessionRecovery !== "NONE"
                          }
                          onChange={event =>
                            selectSavedAccount(
                              event.target.value
                            )
                          }
                          style={{
                            width:"100%",
                            minHeight:"46px",
                            padding:"10px 12px",
                            borderRadius:"10px",
                            border:"1px solid var(--cloud-outline)",
                            background:"var(--cloud-surface)",
                            color:"var(--cloud-foreground)",
                            fontSize:"14px"
                          }}
                        >

                          <option value="">
                            Use another account
                          </option>

                          {savedAccounts.map(account => (
                            <option
                              key={account.id}
                              value={account.id}
                            >
                              {account.branchLabel}
                              {" — "}
                              {account.username}
                            </option>
                          ))}

                        </select>

                        {selectedSavedAccount && (
                          <button
                            type="button"
                            className="pr-cloud-text-button"
                            disabled={savedBusy || submitting}
                            onClick={() =>
                              void removeSelectedSavedAccount()
                            }
                            style={{marginTop:"8px",display:"block",marginLeft:"auto",marginRight:0,textAlign:"right"}}
                          >
                            Remove saved account
                          </button>
                        )}

                      </>
                    )}

                    {savedNotice && (
                      <p
                        role="status"
                        style={{
                          margin:"8px 0",
                          fontSize:"12px",
                          lineHeight:1.5,
                          color:"var(--cloud-foreground-soft)"
                        }}
                      >
                        {savedNotice}
                      </p>
                    )}

                  </div>
                )}
                <div className="pr-cloud-field">
                  <label htmlFor="pr-cloud-identity">
                    Username
                  </label>
                  <input
                    id="pr-cloud-identity" name="paisarule-owner-username"
                    type="text"
                    autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    placeholder="Enter your username"
                    value={identity}
                    disabled={submitting || savedBusy}
                    onChange={(event) => {
                      setSelectedSavedId("");
                      setPassword("");
                      setIdentity(event.target.value);
                    }}
                    required
                  />
                </div>

                <div className="pr-cloud-field">
                  <label htmlFor="pr-cloud-password">
                    Password
                  </label>

                  <div className="pr-cloud-password-wrap">
                    <input
                      id="pr-cloud-password" name="password"
                      type={visible ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder={
                        selectedSavedAccount
                          ? "Saved securely on this device"
                          : "Enter your password"
                      }
                      value={password}
                      disabled={
                        !!selectedSavedAccount ||
                        submitting ||
                        savedBusy
                      }
                      onChange={(event) => {
                        setSelectedSavedId("");
                        setPassword(event.target.value);
                      }}
                      required={!selectedSavedAccount}
                    />

                    <button
                      type="button"
                      className="pr-cloud-eye"
                      onClick={() => setVisible(!visible)}
                      aria-label={visible ? "Hide password" : "Show password"}
                    >
<span aria-hidden="true" style={{fontFamily:"Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif",fontSize:"22px",lineHeight:1,display:"inline-flex",alignItems:"center",justifyContent:"center",width:"26px",height:"26px"}}>{visible ? "\u{1F648}" : "\u{1F441}\uFE0F"}</span>
</button>
                  </div>
                </div>

                <div className="pr-cloud-options">
                  <label className="pr-cloud-remember">
                    <input
                      type="checkbox"
                      checked={remember}
                      disabled={
                        !!selectedSavedAccount ||
                        submitting ||
                        savedBusy
                      }
                      onChange={(event) =>
                        setRemember(event.target.checked)
                      }
                    />
                    Remember me
                  </label>

                  <button
                    type="button"
                    className="pr-cloud-text-button"
                    onClick={() =>
                      setRecoveryOpen(true)
                    }
                  >
                    Forgot Password?
                  </button>
                </div>

                <button
                  className="pr-cloud-primary"
                  type="submit"
                  disabled={submitting || savedBusy || sessionRecovery !== "NONE"}
                  aria-busy={submitting}
                  style={{
                    cursor: submitting ? "wait" : undefined
                  }}
                >
                  {submitting ? "Signing In..." : sessionRecovery === "CHECKING" ? "Checking Session..." : "Sign In"}

                  {submitting ? (
                    <span
                      aria-hidden="true"
                      className="pr-cloud-login-spinner"
                      style={{
                        display: "inline-block",
                        width: "19px",
                        height: "19px",
                        minWidth: "19px",
                        flexShrink: 0,
                        boxSizing: "border-box",
                        border: "2.5px solid rgba(255,255,255,0.30)",
                        borderTopColor: "#ffffff",
                        borderRightColor: "#ffffff",
                        borderRadius: "50%",
                        verticalAlign: "middle",
                        animation: "paisaruleLoginCircleSpin 0.8s linear infinite"
                      }}
                    />
                  ) : (
                    <span aria-hidden="true">
                      &#8594;
                    </span>
                  )}

                  <style>{`
                    @keyframes paisaruleLoginCircleSpin {
                      from { transform: rotate(0deg); }
                      to { transform: rotate(360deg); }
                    }

                    @media (prefers-reduced-motion: reduce) {
                      .pr-cloud-login-spinner {
                        animation: none !important;
                      }
                    }
                  `}</style>
                </button>
              </form>

              <div className="pr-cloud-divider">
                <span>OR</span>
              </div>


              <button
                className="pr-cloud-register"
                type="button"
                aria-disabled={!BUSINESS_REGISTRATION_BUTTON_ENABLED}
                onClick={BUSINESS_REGISTRATION_BUTTON_ENABLED ? openBusinessRegistration : undefined}
              >
                Create Business Account
              </button>

              {/* PAISARULE_T7_RELEASE_DOWNLOAD_UI */}
              {(import.meta.env.VITE_PAISARULE_WEB_ONLY === "1" || showReleaseDownloads === true) && (
                <section
                  className="pr-cloud-release-downloads"
                  aria-label="Download PAISARULE"
                >
                  <h3>Download PAISARULE</h3>
                  <div className="pr-cloud-release-download-grid">
                    <a
                      href="/downloads/windows"
                      download
                      className="pr-cloud-release-download-link"
                      aria-label="Download PAISARULE for Windows"
                    >
                      <span>Windows</span>
                      <small>Download EXE</small>
                    </a>
                    <a
                      href="/downloads/android"
                      download
                      className="pr-cloud-release-download-link"
                      aria-label="Download PAISARULE for Android"
                    >
                      <span>Android</span>
                      <small>Download APK</small>
                    </a>
                  </div>
                </section>
              )}

              <dialog
                ref={removalDialogRef}
                className="pr-login-popup-dialog pr-saved-removal-dialog"
                aria-labelledby="pr-saved-removal-title"
                aria-describedby="pr-saved-removal-description"
                onCancel={(event) => {
                  event.preventDefault();
                  closeRemovalPopup();
                }}
              >
                <button
                  type="button"
                  className="pr-login-popup-close"
                  aria-label="Close"
                  disabled={savedBusy}
                  onClick={closeRemovalPopup}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>

                <div
                  className={
                    "pr-login-popup-icon " +
                    (removalPopup === "SUCCESS"
                      ? "pr-saved-removal-success"
                      : removalPopup === "CONFIRM"
                      ? "pr-saved-removal-warning"
                      : "")
                  }
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 48 48">
                    {removalPopup === "SUCCESS" ? (
                      <>
                        <circle cx="24" cy="24" r="20" />
                        <path d="M14 24l7 7 13-14" />
                      </>
                    ) : removalPopup === "CONFIRM" ? (
                      <>
                        <path d="M10 14h28M18 14V9h12v5" />
                        <path d="M14 14l2 27h16l2-27M21 20v14M27 20v14" />
                      </>
                    ) : (
                      <>
                        <circle cx="24" cy="24" r="20" />
                        <path d="M17 17l14 14M31 17L17 31" />
                      </>
                    )}
                  </svg>
                </div>

                <h2 id="pr-saved-removal-title">
                  {removalPopup === "CONFIRM"
                    ? "Remove Saved Account?"
                    : removalPopup === "SUCCESS"
                    ? "Saved Account Removed!"
                    : "Removal Unsuccessful"}
                </h2>

                <p
                  id="pr-saved-removal-description"
                  className="pr-login-popup-description"
                >
                  {removalPopup === "CONFIRM"
                    ? "Are you sure you want to remove this saved account from this device?"
                    : removalPopup === "SUCCESS"
                    ? "Your saved account has been successfully removed from this device."
                    : removalError}
                </p>

                <p className="pr-login-popup-detail">
                  {removalPopup === "ERROR"
                    ? "You can retry from the sign-in page."
                    : "Your business account and cloud data will remain safe."}
                </p>

                {removalPopup === "CONFIRM" ? (
                  <div className="pr-saved-removal-actions">
                    <button
                      type="button"
                      autoFocus
                      className="pr-login-popup-action pr-saved-removal-cancel"
                      disabled={savedBusy}
                      onClick={closeRemovalPopup}
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      className="pr-login-popup-action"
                      disabled={savedBusy}
                      onClick={() => void removeSelectedSavedAccount(true)}
                    >
                      {savedBusy ? "Removing..." : "Remove"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="pr-login-popup-action"
                    disabled={savedBusy}
                    onClick={closeRemovalPopup}
                  >
                    OK
                  </button>
                )}

                <p className="pr-login-popup-footer">
                  Secure Cloud Access · PAISARULE
                </p>
              </dialog>

              {message && !loginPopup && (
                <p className="pr-cloud-message" role="status">
                  {message}
                </p>
              )}

              {loginPopup && (
                <dialog
                  className="pr-login-popup-dialog"
                  aria-labelledby="pr-login-popup-title"
                  aria-describedby="pr-login-popup-description"
                  ref={(element) => {
                    if (element && !element.open) {
                      element.showModal();
                    }
                  }}
                  onCancel={(event) => {
                    event.preventDefault();
                    if (alreadyLoggedIn && remoteConflict) {
                      void cancelRemoteFlow();
                    } else {
                      setMessage("");
                    }
                  }}
                >
                  <button
                    type="button"
                    className="pr-login-popup-close"
                    aria-label="Close message"
                    disabled={remoteBusy || remoteUncertain}
                    onClick={() => {
                      if (alreadyLoggedIn && remoteConflict) {
                        void cancelRemoteFlow();
                      } else {
                        setMessage("");
                      }
                    }}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6 6L18 18M18 6L6 18" />
                    </svg>
                  </button>

                  <div className="pr-login-popup-icon">
                    <svg viewBox="0 0 48 48" aria-hidden="true">
                      <circle cx="24" cy="24" r="19" />
                      <path d="M17 17L31 31M31 17L17 31" />
                    </svg>
                  </div>

                  <h2 id="pr-login-popup-title">
                    {loginPopup.title}
                  </h2>

                  <p
                    id="pr-login-popup-description"
                    className="pr-login-popup-description"
                  >
                    {loginPopup.description}
                  </p>

                  <p className="pr-login-popup-detail">
                    {loginPopup.detail}
                  </p>

                  {alreadyLoggedIn && remoteConflict && (
                    <div style={{ marginBottom: 18 }}>
                      <p className="pr-login-popup-detail">
                        Registered Gmail: {remoteConflict.maskedEmail}
                      </p>

                      {remoteOtpSent && !remoteUncertain && (
                        <input
                          aria-label="Remote logout verification code"
                          autoComplete="one-time-code"
                          inputMode="numeric"
                          maxLength={6}
                          value={remoteOtp}
                          disabled={remoteBusy}
                          placeholder="Enter 6-digit OTP"
                          onChange={(event) =>
                            setRemoteOtp(
                              event.target.value.replace(/[^0-9]/g, "")
                            )
                          }
                          style={{
                            boxSizing: "border-box",
                            width: "100%",
                            padding: 12,
                            borderRadius: 10,
                            textAlign: "center",
                            border: "1px solid var(--cloud-outline)",
                            fontSize: 16
                          }}
                        />
                      )}

                      {remoteMessage && (
                        <p role="status" className="pr-login-popup-detail">
                          {remoteMessage}
                        </p>
                      )}

                      {remoteOtpSent && !remoteUncertain && (
                        <button
                          type="button"
                          disabled={remoteBusy}
                          className="pr-cloud-text-button"
                          onClick={() => void sendRemoteCode()}
                        >
                          Resend Code
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    autoFocus
                    className="pr-login-popup-action"
                    disabled={
                      remoteBusy ||
                      (remoteUncertain && !remoteReplacement.current) ||
                      (!remoteUncertain &&
                       alreadyLoggedIn &&
                       remoteOtpSent &&
                       remoteOtp.length !== 6)
                    }
                    onClick={() => {
                      if (remoteUncertain) {
                        void retryRemoteHandoff();
                        return;
                      }

                      if (alreadyLoggedIn && remoteConflict) {
                        if (remoteOtpSent) {
                          void confirmRemoteLogout();
                        } else {
                          void sendRemoteCode();
                        }
                      } else {
                        setMessage("");
                      }
                    }}
                  >
                    {remoteBusy
                      ? "Please wait..."
                      : remoteUncertain
                      ? (remoteReplacement.current
                          ? "Retry Secure Session"
                          : "Session Verification Required")
                      : alreadyLoggedIn && remoteOtpSent
                      ? "Verify OTP & Logout"
                      : loginPopup.action}
                  </button>

                  <p className="pr-login-popup-footer">
                    Secure Cloud Access &middot; PAISARULE
                  </p>
                </dialog>
              )}
            </div>

            <p className="pr-cloud-secure-note">
              Secure Cloud Access · PAISARULE
            </p>
          </div>

          <footer className="pr-cloud-footer">
            © PAISARULE · All rights reserved
          </footer>
        </section>
      </div>
    </main>
  );
}