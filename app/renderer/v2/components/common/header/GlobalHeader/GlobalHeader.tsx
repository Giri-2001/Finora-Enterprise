/* ===========================================================
   FINORA ENTERPRISE OS™

   FILE: GlobalHeader.tsx

   RESPONSIBILITY:
   - Render the FINORA global header
   - Use the central FINORA Theme Engine
   - Use the central Responsive Engine
   - Provide five global theme switch buttons
   - Preserve existing navigation / notification /
     profile / logout behavior

   IMPORTANT:
   - Theme values come ONLY from ThemeProvider / Theme Registry.
   - Responsive geometry comes ONLY from Responsive Engine.
   - No local theme definitions.
   - No local theme storage.
   - Theme selector resolves each swatch from FINORA_THEMES.
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Capacitor,
  registerPlugin,
} from "@capacitor/core";

import {
  ArrowLeft,
  Maximize2,
  WalletCards,
} from "lucide-react";
interface FinoraFullscreenNativePlugin {
  toggleFullscreen():
    Promise<{
      fullscreen: boolean;
    }>;
}

const finoraFullscreenNative =
  registerPlugin<FinoraFullscreenNativePlugin>(
    "FinoraFullscreen",
  );

import type {
  GlobalHeaderProps,
} from "./types";


import {
  buildDepartmentTitle,
} from "./helpers";


import ReceptionLogo
  from "../../navigation/ReceptionLogo";


import NotificationBell
  from "../../navigation/NotificationBell";


import AdminProfile
  from "../../navigation/AdminProfile";


import {
  FINORA_BUSINESS_DATE_CHANGED_EVENT,
  getSession,
} from "../../../../store/authStore";

import {
  formatBusinessDateForDisplay,
} from "../../../../services/business/businessDateService";

import {
  useEffect as finoraHeaderUseEffect,
  useState as finoraHeaderUseState,
} from "react";

import {
  loadFinoraServerSettingsIdentity,
} from "../../../../services/business/finoraServerSettingsIdentity";
import {
  getBusinessContext,
} from "../../../../services/business/businessContextService";

import {
  useResponsive,
} from "../../../../utils/responsive";

import {
  formatRupee,
} from "../../../../utils/currency/formatCurrency";


import type {
  ResponsiveTokens,
} from "../../../../utils/responsive/tokens";


import { getFinoraServerWalletBridge } from "../../../../services/wallet/finoraServerWalletBridge";
import {
  isFinoraAndroidWallet,
  getFinoraAndroidWalletBalance,
} from "../../../../services/wallet/finoraAndroidWalletBridge";

import {
  subscribeWalletBalanceUpdates,
} from "../../../../services/wallet/walletBalanceEvent";

import {
  useTheme,
} from "../../../../themes/provider";


import {
  FINORA_THEMES,
} from "../../../../themes/definitions";


import {
  createGlobalHeaderStyles,
} from "./styles";


/* ===========================================================
   COMPONENT
=========================================================== */

export default function GlobalHeader({
  cloudPreview = false,
  cloudBusinessName,
  cloudBusinessDate,

  department,

  onBack,

  canGoBack,

  onRefreshCurrentPage,

  onLogout,

  notificationUnreadCount = 0,
  onNotificationsClick,




}: GlobalHeaderProps) {


  /* =========================================================
     RESPONSIVE ENGINE
  ========================================================= */

  const {
    tokens,
    isMobile,
  } = useResponsive();

  const [headerViewportWidth, setHeaderViewportWidth] =
    useState(() => window.innerWidth);

  useLayoutEffect(() => {
    const update = () =>
      setHeaderViewportWidth(window.innerWidth);

    window.addEventListener("resize", update);
    update();

    return () =>
      window.removeEventListener("resize", update);
  }, []);

  const isTablet =
    tokens.meta.viewport === "tablet" ||
    (!isMobile && headerViewportWidth <= 1200);

  const useTwoRowHeader =
    isMobile || isTablet;


  /* =========================================================
     RESPONSIVE TOKEN CONTRACT ALIGNMENT
  =========================================================

  The Responsive Engine runtime already provides the complete
  token set, including:

    tokens.themeSelector

  GlobalHeader/styles.ts consumes the canonical ResponsiveTokens
  contract exported from:

    utils/responsive/tokens.ts

  The explicit type alignment below prevents TypeScript from
  treating two structurally identical ResponsiveTokens imports
  as incompatible contracts.

  No responsive values are created here.
  ========================================================= */

  const globalHeaderTokens =
    tokens as ResponsiveTokens;
  // =========================================================
  // ACTIVE LOGIN BUSINESS DATE
  // =========================================================
  //
  // Display only. Changing the operational date requires a
  // fresh authenticated Login session.
  // =========================================================

  const [
    businessDateRevision,
    setBusinessDateRevision,
  ] = useState(0);

  useEffect(() => {
    const refreshBusinessDate = () => {
      setBusinessDateRevision(
        (revision) => revision + 1,
      );
    };

    window.addEventListener(
      FINORA_BUSINESS_DATE_CHANGED_EVENT,
      refreshBusinessDate,
    );

    return () => {
      window.removeEventListener(
        FINORA_BUSINESS_DATE_CHANGED_EVENT,
        refreshBusinessDate,
      );
    };
  }, []);

  const authenticatedSession =
    cloudPreview ? null : getSession();

  void businessDateRevision;

  const loginDateDisplay =
    formatBusinessDateForDisplay(
      cloudPreview
        ? cloudBusinessDate
        : authenticatedSession?.businessDate,
    ) || "--";

  const businessContext =
    cloudPreview ? null : getBusinessContext();

    // FINORA_R197_G_SERVER_HEADER_IDENTITY
  // Display-only identity. Never grants authentication.
  // Only server-verified matching business scope is shown.

  const finoraHeaderOwnerId =
    businessContext?.ownerId?.trim() ?? "";

  const finoraHeaderBusinessId =
    businessContext?.businessId?.trim() ?? "";

  const finoraHeaderBranchId =
    businessContext?.branchId?.trim() ?? "";

  const [finoraVerifiedHeaderName, setFinoraVerifiedHeaderName] =
    finoraHeaderUseState("");

  finoraHeaderUseEffect(() => {
    let active = true;

    // Clear previous identity immediately when scope changes.
    setFinoraVerifiedHeaderName("");

    if (
      !finoraHeaderOwnerId ||
      !finoraHeaderBusinessId ||
      !finoraHeaderBranchId
    ) {
      return () => {
        active = false;
      };
    }

    async function loadHeaderIdentity(): Promise<void> {
      try {
        const result = await loadFinoraServerSettingsIdentity({
          ownerId: finoraHeaderOwnerId,
          businessId: finoraHeaderBusinessId,
          branchId: finoraHeaderBranchId,
        });

        if (!active || !result.success) {
          return;
        }

        const identity = result.data;

        if (
          identity.ownerId !== finoraHeaderOwnerId ||
          identity.businessId !== finoraHeaderBusinessId ||
          identity.branchId !== finoraHeaderBranchId
        ) {
          return;
        }

        const verifiedName = identity.businessName.trim();

        if (verifiedName) {
          setFinoraVerifiedHeaderName(verifiedName);
        }
      } catch {
        // Display remains blank if identity is unavailable.
        // No unauthenticated or cross-branch fallback.
      }
    }

    void loadHeaderIdentity();

    return () => {
      active = false;
    };
  }, [
    finoraHeaderOwnerId,
    finoraHeaderBusinessId,
    finoraHeaderBranchId,
  ]);

  const businessName = cloudPreview
    ? (cloudBusinessName ?? "")
    : finoraVerifiedHeaderName;
  // =========================================================
  // LIVE FINORA WALLET BALANCE
  // =========================================================

  const [
    walletBalance,
    setWalletBalance,
  ] = useState<number | null>(
    null,
  );

  const walletOwnerId =
    String(
      authenticatedSession
        ?.ownerId ?? "",
    ).trim();

  const walletBusinessId =
    String(
      authenticatedSession
        ?.businessId ?? "",
    ).trim();

  const walletBranchId =
    String(
      authenticatedSession
        ?.branchId ?? "",
    ).trim();

  useEffect(() => {
    let cancelled =
      false;

    if (
      !walletOwnerId ||
      !walletBusinessId ||
      !walletBranchId
    ) {
      setWalletBalance(
        null,
      );

      return;
    }

    // FINORA_P1_582F_VERIFIED_HEADER
    // Never use a workspace balance as a substitute for PostgreSQL.
    let requestNumber = 0;
    setWalletBalance(null);

    async function refreshHeaderWalletBalance(): Promise<void> {
      const thisRequest = ++requestNumber;
      // FINORA_P1_722T_ANDROID_HEADER
      // Read-only authenticated PostgreSQL Wallet balance.
      const android = isFinoraAndroidWallet();
      const bridge = android ? null : getFinoraServerWalletBridge();

      if (!android && !bridge) {
        if (!cancelled && thisRequest === requestNumber) {
          setWalletBalance(null);
        }
        return;
      }

      try {
        const result = android
          ? await getFinoraAndroidWalletBalance()
          : await bridge!.balance();
        if (cancelled || thisRequest !== requestNumber) return;

        if (!result.success) {
          setWalletBalance(null);
          return;
        }

        const value = result.data;
        if (
          value.source !== "POSTGRESQL_WALLETS" ||
          value.currency !== "INR" ||
          !/^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/.test(value.balanceInr) ||
          !/^[0-9]{8,12}$/.test(value.walletId)
        ) {
          setWalletBalance(null);
          return;
        }

        const amount = Number(value.balanceInr);
        setWalletBalance(
          Number.isFinite(amount) && amount >= 0 ? amount : null
        );
      } catch {
        if (!cancelled && thisRequest === requestNumber) {
          setWalletBalance(null);
        }
      }
    }

    const onVerifiedBalanceRefresh = () => {
      void refreshHeaderWalletBalance();
    };

    window.addEventListener(
      "finora:verified-wallet-balance-refresh",
      onVerifiedBalanceRefresh,
    );

    const unsubscribe =
      subscribeWalletBalanceUpdates(
        () => {
          void refreshHeaderWalletBalance();
        },
      );

    void refreshHeaderWalletBalance();

    return () => {
      cancelled =
        true;

      unsubscribe();
      window.removeEventListener(
        "finora:verified-wallet-balance-refresh",
        onVerifiedBalanceRefresh,
      );
    };
  }, [
    walletOwnerId,
    walletBusinessId,
    walletBranchId,
  ]);

  const walletBalanceDisplay =
    walletBalance === null
      ? "₹--"
      : formatRupee(
          walletBalance,
        );


  /* =========================================================
     FINORA THEME ENGINE
  =========================================================

  Active application theme:

    ThemeProvider
        ↓
    FINORA Theme Registry
        ↓
    useTheme()
        ↓
    GlobalHeader

  The selector uses the same central registry.

  No local theme definitions are created here.
  ========================================================= */

  const {

    theme,

    themeId,

    setTheme,

    themes,

  } = useTheme();


  /* =========================================================
     STYLES
  ========================================================= */

  const {

    containerStyle,

    leftStyle,

    centerStyle,

    departmentStyle,

    rightStyle,

    mobileSecondRowStyle,

    loginDateStyle,

    actionStyle,
    backButtonStyle,

    backIconStyle,

    themePickerStyle,

    themeButtonStyle,

  } =
    createGlobalHeaderStyles(

      globalHeaderTokens,

      canGoBack,

      theme,

    );


  /* =========================================================
     RENDER
  ========================================================= */

  // PAISARULE_T6_R7_UNIVERSAL_HEADER_CENTER
  // Center against the full header, never the remaining flex space.
  const headerRef = useRef<HTMLElement>(null);
  const headerLeftRef = useRef<HTMLDivElement>(null);
  const headerRightRef = useRef<HTMLDivElement>(null);
  const headerDateRef = useRef<HTMLSpanElement>(null);
  const headerWalletRef = useRef<HTMLDivElement>(null);

  const [centerWidth, setCenterWidth] = useState(0);

  const dedicatedTitleRow =
    useTwoRowHeader &&
    (headerViewportWidth <= 400 || centerWidth < 100);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const left = headerLeftRef.current;
    const right = headerRightRef.current;
    const date = headerDateRef.current;
    const wallet = headerWalletRef.current;

    if (!header || !left || !right || !date || !wallet) {
      return;
    }

    const measure = () => {
      const bounds = header.getBoundingClientRect();
      const midpoint = bounds.left + bounds.width / 2;

      const leftBoundary = useTwoRowHeader
        ? date.getBoundingClientRect().right
        : left.getBoundingClientRect().right;

      const rightBoundary = useTwoRowHeader
        ? wallet.getBoundingClientRect().left
        : right.getBoundingClientRect().left;

      const gap = globalHeaderTokens.spacing.small;

      const half = Math.max(
        0,
        Math.min(
          midpoint - leftBoundary - gap,
          rightBoundary - midpoint - gap,
        ),
      );

      const nextWidth = Math.floor(half * 2);

      setCenterWidth((current) =>
        current === nextWidth ? current : nextWidth,
      );
    };

    measure();

    const observer = new ResizeObserver(measure);

    [header, left, right, date, wallet].forEach(
      (element) => observer.observe(element),
    );

    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [
    useTwoRowHeader,
    globalHeaderTokens.spacing.small,
    loginDateDisplay,
    walletBalanceDisplay,
    businessName,
    department,
  ]);
  return (

    <header
      ref={headerRef}
      style={
        dedicatedTitleRow
          ? {
              ...containerStyle,
              width: "100%",
              maxWidth: "100%",
              minWidth: 0,
              boxSizing: "border-box",
              height: "auto",
              minHeight: "126px",
              gridTemplateColumns:
                "minmax(0, 1fr) auto minmax(0, 1fr)",
              gridTemplateRows: "44px 44px auto",
              rowGap: "4px",
              paddingInline: "4px",
              paddingBottom: "6px",
              alignItems: "center",
            }
          : isTablet ? {
              ...containerStyle,
              height: "102px",
              minHeight: "102px",
              paddingTop: "8px",
              gridTemplateColumns:
                "minmax(0, 1fr) auto minmax(0, 1fr)",
              gridTemplateRows:
                "44px 34px",
              rowGap: "4px",
              alignItems: "center",
              overflow: "visible",
              boxSizing: "border-box",
            }
          : containerStyle
      }
    >


      {/* =====================================================
         LEFT
      ===================================================== */}

      <div
        ref={headerLeftRef}
        style={
          useTwoRowHeader
            ? {
                ...leftStyle,

                gridColumn:
                  "1",

                gridRow:
                  "1",

                alignSelf:
                  "center",

                justifySelf:
                  "start",

                overflow:
                  "visible",

                zIndex:
                  2,
              }
            : leftStyle
        }
      >

        <button

          type="button"

          aria-label="Go back"

          title={
            canGoBack
              ? "Back"
              : "No previous page"
          }

          disabled={
            !canGoBack
          }

          onClick={
            onBack
          }

          style={
            backButtonStyle
          }

        >

          <span

            aria-hidden="true"

            style={
              backIconStyle
            }

          >
            {useTwoRowHeader ? (
              <ArrowLeft
                size="1em"
                strokeWidth={2}
                aria-hidden="true"
              />
            ) : "\u2190"}
          </span>

        </button>


        <ReceptionLogo
          onClick={onRefreshCurrentPage}
          title="Refresh current page"
        brandTitle={businessName}
        />

        {/* FINORA_R197_H_R1_DUPLICATE_REMOVED: Original ReceptionLogo owns the label. */}

      </div>


      {/* =====================================================
         CENTER
      ===================================================== */}

      <div
        style={
          useTwoRowHeader
            ? {
                ...centerStyle,
                gridColumn: "1 / -1",
                gridRow: dedicatedTitleRow ? "3" : "2",
                width: dedicatedTitleRow
                  ? "100%"
                  : `${centerWidth}px`,
                maxWidth: "100%",
                justifySelf: "center",
                alignSelf: "center",
                overflow: "hidden",
                pointerEvents: "none",
              }
            : {
                ...centerStyle,
                position: "absolute",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%)",
                width: `${centerWidth}px`,
                maxWidth: "100%",
                gridColumn: "auto",
                gridRow: "auto",
                overflow: "hidden",
                pointerEvents: "none",
                zIndex: 1,
              }
        }
      >

        <div
          style={
            {
              ...departmentStyle,
              width: "100%",
              minWidth: 0,
              maxWidth: "100%",
              textAlign: "center",
              overflow: "hidden",
              textOverflow: dedicatedTitleRow ? "clip" : "ellipsis",
              whiteSpace: dedicatedTitleRow ? "normal" : "nowrap",
              overflowWrap: dedicatedTitleRow ? "anywhere" : "normal",
              transform: "none",
            }
          }
        >

          {
            isMobile &&
            buildDepartmentTitle(
              department,
            ) === "Customer Department"
              ? "Customers"
              : isMobile &&
                  buildDepartmentTitle(
                    department,
                  ) === "Notification Center"
                ? "Notifications"
                : buildDepartmentTitle(
                    department,
                  )
          }

        </div>

      </div>


      {/* =====================================================
         RIGHT
      ===================================================== */}

      <div
        ref={headerRightRef}
        style={
          useTwoRowHeader
            ? {
                ...rightStyle,

                width: "100%",

                display: "grid",

                gridTemplateColumns:
                  "minmax(0, 1fr) auto minmax(0, 1fr)",

                gridTemplateRows:
                  "auto auto",

                gridColumn:
                  "1 / -1",

                gridRow:
                  "1 / 3",

                alignItems:
                  "center",

                pointerEvents:
                  "none",
              }
            : rightStyle
        }
      >

        {/* ===================================================
           ACTIVE LOGIN DATE — DISPLAY ONLY
        =================================================== */}

        <span
          ref={headerDateRef}
          style={
            useTwoRowHeader
              ? {
                  ...loginDateStyle,

                  gridColumn:
                    "1",

                  gridRow:
                    "2",

                  justifySelf:
                    "start",

                  pointerEvents:
                    "auto",
                }
              : loginDateStyle
          }
          aria-label="Active FINORA Login Date"
          title="Active FINORA Login Date"
        >
          {loginDateDisplay}
        </span>


        {/* ===================================================
           TOP CONTROLS
        =================================================== */}

        <div
          style={
            useTwoRowHeader
              ? {
                  display:
                    "flex",

                  alignItems:
                    "center",

                  justifyContent:
                    "flex-end",

                  gap:
                    `${globalHeaderTokens.spacing.small}px`,

                  gridColumn:
                    "2 / 4",

                  gridRow:
                    "1",

                  justifySelf:
                    "end",

                  pointerEvents:
                    "auto",
                }
              : {
                  display:
                    "contents",
                }
          }
        >

          {/* =================================================
             FINORA THEME SELECTOR
          ================================================= */}

          <div
            style={
              themePickerStyle
            }
            role="group"
            aria-label="Theme selector"
          >
            {
              themes.map(
                (
                  option,
                ) => {

                  const active =
                    option.id ===
                    themeId;

                  const optionTheme =
                    FINORA_THEMES[
                      option.id
                    ] ??
                    theme;

                  return (

                    <button

                      key={
                        option.id
                      }

                      type="button"

                      title={
                        option.name
                      }

                      aria-label={
                        `Use ${option.name} theme`
                      }

                      aria-pressed={
                        active
                      }

                      onClick={() => {

                        setTheme(
                          option.id,
                        );

                      }}

                      style={
                        themeButtonStyle(

                          optionTheme,

                          active,

                        )
                      }

                    />

                  );

                },
              )
            }

          </div>


          {/* =================================================
             NOTIFICATIONS
          ================================================= */}

          <NotificationBell

            unreadCount={notificationUnreadCount}

            disabled={!onNotificationsClick}
            onClick={onNotificationsClick}

          />


          {/* =================================================
             ADMIN PROFILE
          ================================================= */}

          <AdminProfile
            adminName="Admin"
            onClick={() => {
              /* Admin menu */
            }}
            onLogout={
              onLogout
            }
          />

        </div>


        {/* ===================================================
           PAISARULE WALLET
        =================================================== */}

        <div
          ref={headerWalletRef}
          style={
            useTwoRowHeader
              ? {
                  gridColumn: "3",
                  gridRow: "2",
                  justifySelf: "end",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  minWidth: 0,
                }
              : {
                  display: "contents",
                }
          }
        >

        <button

          type="button"

          disabled aria-disabled={true}

          aria-label="PAISARULE Wallet unavailable. Display placeholder only."

          title="Wallet unavailable - display placeholder only"

          style={
            useTwoRowHeader
              ? {
                  ...actionStyle,

                  gridColumn:
                    "3",

                  gridRow:
                    "2",

                  justifySelf:
                    "end",

                  pointerEvents:
                    "auto",

                  width:
                    "max-content",

                  maxWidth:
                    "none",

                  flexShrink:
                    0,

                  overflow:
                    "visible",

                  textOverflow:
                    "clip",

                  color:
                    departmentStyle.color,
                }
              : {
                  ...actionStyle,

                  width:
                    "max-content",

                  maxWidth:
                    "none",

                  flexShrink:
                    0,

                  overflow:
                    "visible",

                  textOverflow:
                    "clip",

                  color:
                    departmentStyle.color,
                }
          }

        >
          <WalletCards
            aria-hidden="true"
            size={
              globalHeaderTokens
                .icon
                .md
            }
            strokeWidth={
              2
            }
          />

          <span
            style={{
              fontWeight:
                isMobile
                  ? 750
                  : 750,

              fontSize:
                isMobile
                  ? "calc(1em + 1px)"
                  : undefined,

              fontFamily:
                isMobile
                  ? "Inter, ui-sans-serif, system-ui, sans-serif"
                  : undefined,

              letterSpacing:
                isMobile
                  ? ".04em"
                  : undefined,

              fontVariantNumeric:
                isMobile
                  ? "tabular-nums"
                  : undefined,
            }}
          >
            {"\u20B9 1"}
          </span>

        </button>

        {(
          !isMobile && !window.matchMedia("(max-width: 900px)").matches && Capacitor.getPlatform() !== "android" && (
            Boolean(window.finora?.windowControls?.toggleFullscreen) ||
            (
              cloudPreview &&
              Capacitor.getPlatform() === "web" &&
              document.fullscreenEnabled &&
              typeof document.documentElement.requestFullscreen === "function" &&
              typeof document.exitFullscreen === "function"
            )
          )
        ) ? (
          <button
            type="button"
            onClick={() => {
              if (
                Capacitor.getPlatform() === "android"
              ) {
                void finoraFullscreenNative
                  .toggleFullscreen();

                return;
              }

              if (
                window.finora
                  ?.windowControls
                  ?.toggleFullscreen
              ) {
                void window.finora
                  .windowControls
                  .toggleFullscreen();

                return;
              }

              // Browser-only compatibility.
              // Reuse the original fullscreen control.
              if (
                cloudPreview &&
                Capacitor.getPlatform() === "web" &&
                document.fullscreenEnabled
              ) {
                void (async () => {
                  try {
                    if (document.fullscreenElement) {
                      await document.exitFullscreen();
                    } else {
                      await document.documentElement.requestFullscreen();
                    }
                  } catch {
                    // Browser policy may deny fullscreen.
                  }
                })();
              }
            }}
            aria-label="Toggle Full Screen"
            title="Toggle Full Screen"
            style={{
              ...actionStyle,
              width: "42px",
              minWidth: "42px",
              maxWidth: "42px",
              padding: 0,
              flexShrink: 0,
              justifyContent: "center",
              color:
                departmentStyle.color,
            }}
          >
            <Maximize2
              aria-hidden="true"
              size={
                globalHeaderTokens
                  .icon
                  .md
              }
              strokeWidth={2}
            />
          </button>
        ) : null}

        </div>

      </div>

    </header>

  );

}


/* ===========================================================
   END
=========================================================== */
