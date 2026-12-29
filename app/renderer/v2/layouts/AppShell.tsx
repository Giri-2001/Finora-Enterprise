// ============================================================
// FINORA ENTERPRISE OS™
//
// V2 APPLICATION SHELL™
//
// RESPONSIBILITY:
//
// - Provide the global authenticated application shell
// - Provide centralized application navigation
// - Provide global Back navigation
// - Provide global logout access
// - Host the active V2 page
// - Establish the exact viewport height
// - Allow child Studio layouts to consume remaining height
// - Provide the global page scrolling boundary
//
// IMPORTANT:
//
// - Does NOT access authStore directly.
// - Does NOT access localStorage.
// - Does NOT initialize storage.
// - Does NOT access filesystem.
// - Does NOT use Electron IPC.
// - Navigation is delegated to the authenticated application.
// - Responsive dimensions remain owned by the Responsive Engine.
//
// VERSION : 2.6
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import { useCallback, useEffect, useState } from "react";
import type { ReactNode, ComponentProps, CSSProperties } from "react";
import NotificationCenter from "../components/notifications/customer-notifications.T7/NotificationCenter.T7";

import { useTheme } from "../themes/provider";

import GlobalHeader from "../components/common/header/GlobalHeader";

// ============================================================
// PAGE TYPE
// ============================================================

export type AppPage =
  | "reception"
  | "dashboard"
  | "customers"
  | "customerDepartment"
  | "loans"
  | "collections"
  | "accounts"
  | "reports"
  | "notifications"
  | "settings"
  | "wallet";

// ============================================================
// PROPS
// ============================================================

interface AppShellProps {
  cloudPreview?: boolean;
  cloudBusinessName?: string;
  cloudBusinessDate?: string;
  children: ReactNode;

  page: AppPage;

  pageRefreshKey: number;

  constrainPageToViewport?: boolean;

  onNavigate: (page: AppPage) => void;

  onBack: () => void;

  canGoBack: boolean;

  onRefreshCurrentPage: () => void;

  onLogout: () => void;

  notificationUnreadCount?: number;

  notificationInbox?: Readonly<{
    api: ComponentProps<typeof NotificationCenter>["api"];
    scopeKey: string;
  }>;

  onNotificationsClick?: () => void;

  onWalletClick?: () => void;
}

// ============================================================
// COMPONENT
// ============================================================

export default function AppShell({
  cloudPreview = false,
  cloudBusinessName,
  cloudBusinessDate,
  children,

  page,

  pageRefreshKey,

  constrainPageToViewport = false,

  onNavigate: _onNavigate,

  onBack,

  canGoBack,

  onRefreshCurrentPage,

  onLogout,

  notificationUnreadCount = 0,
  notificationInbox,

  onWalletClick,
}: AppShellProps) {
  // ==========================================================
  // DEPARTMENT TITLE
  // ==========================================================

  const { theme } = useTheme();

  const [openNotificationScope, setOpenNotificationScope] =
    useState<string | null>(null);

  const [notificationBadge, setNotificationBadge] =
    useState<{ scopeKey: string; count: number } | null>(null);

  const notificationScope = notificationInbox?.scopeKey;

  const notificationOpen =
    Boolean(
      notificationInbox &&
      notificationScope &&
      openNotificationScope === notificationScope
    );

  useEffect(() => {
    setOpenNotificationScope(null);
    setNotificationBadge(null);
  }, [notificationScope]);

  const effectiveNotificationCount =
    notificationInbox && notificationBadge &&
    notificationBadge.scopeKey === notificationScope
      ? notificationBadge.count
      : notificationUnreadCount;

  const updateNotificationBadge = useCallback((value: number) => {
    if (!notificationScope || !Number.isSafeInteger(value) || value < 0) return;
    setNotificationBadge(previous =>
      previous?.scopeKey === notificationScope && previous.count === value
        ? previous
        : {scopeKey: notificationScope, count: value}
    );
  }, [notificationScope]);

  function openNotifications() {
    if (!notificationInbox || !notificationScope) return;
    setOpenNotificationScope(notificationScope);
  }

  function closeNotifications() {
    setOpenNotificationScope(null);
  }

  const department =
    page === "reception"
      ? "Reception"
      : page === "dashboard"
        ? "Dashboard"
        : page === "customers"
          ? "Customers"
          : page === "customerDepartment"
            ? "Customer Department"
            : page === "loans"
              ? "Loans"
              : page === "collections"
                ? "Collections"
                : page === "accounts"
                  ? "Accounts"
                  : page === "reports"
                    ? "Reports"
                    : page === "notifications"
                      ? "Notification Center"
                      : page === "settings"
                        ? "Settings"
                        : page === "wallet"
                          ? "PAISARULE Wallet"
                          : "Reception";

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <main
      style={{
        // ----------------------------------------------------
        // VIEWPORT
        // ----------------------------------------------------

        width: "100%",

        height: "100%",

        minWidth: 0,

        minHeight: 0,

        boxSizing: "border-box",

        // ----------------------------------------------------
        // APPLICATION LAYOUT
        // ----------------------------------------------------

        display: "flex",

        flexDirection: "column",

        // ----------------------------------------------------
        // IMPORTANT
        //
        // AppShell remains the viewport shell.
        //
        // The page area below the header owns the single
        // scrolling boundary.
        // ----------------------------------------------------

        overflow: "hidden",

        // ----------------------------------------------------
        // GLOBAL BACKGROUND
        // ----------------------------------------------------

        background: theme.colors.background.page,

        position: "relative",
      }}
    >
      {/* =====================================================
          GLOBAL HEADER

          AppShell owns the single global header.

          This prevents StudioLayout from creating duplicate
          headers and keeps Back navigation centralized.
      ===================================================== */}

      <GlobalHeader
        cloudPreview={cloudPreview}
        cloudBusinessName={cloudBusinessName}
        cloudBusinessDate={cloudBusinessDate}
        department={notificationOpen ? "Notification Center" : department}
        onBack={notificationOpen ? closeNotifications : onBack}
        canGoBack={notificationOpen || canGoBack}
        onRefreshCurrentPage={onRefreshCurrentPage}
        onLogout={onLogout}
        notificationUnreadCount={effectiveNotificationCount}
        onNotificationsClick={notificationInbox ? openNotifications : undefined}
        onWalletClick={onWalletClick}
      />

      {/* =====================================================
          ACTIVE V2 PAGE SCROLL AREA

          IMPORTANT:

          - Header remains outside this scrolling boundary.
          - This is the ONLY outer page scrolling boundary.
          - Short pages receive the remaining viewport height.
          - Long pages are allowed to grow naturally.
      ===================================================== */}

      <div
        key={`${page}:${pageRefreshKey}`}
        style={{
          width: "100%",

          minWidth: 0,

          minHeight: 0,

          flex: "1 1 auto",

          boxSizing: "border-box",

          display: notificationOpen ? "none" : "flex",

          flexDirection: "column",

          overflowX: "hidden",

          overflowY: constrainPageToViewport ? "hidden" : "auto",

          WebkitOverflowScrolling: "touch",
        }}
      >
        {/* =================================================
            PAGE CONTENT HOST

            RESPONSIBILITY:

            - Host the active V2 page.
            - Consume remaining viewport height when the
              page content is shorter than the viewport.
            - Grow naturally when page content becomes taller
              than the available viewport.
            - Never create an artificial minHeight: "100%".
            - Never introduce another scrolling boundary.

            IMPORTANT:

            flex: "1 0 auto"

            means:

            flex-grow  = 1
            flex-shrink = 0
            flex-basis = auto

            Therefore:

            SHORT PAGE
              → consumes remaining available height

            LONG PAGE
              → retains its natural content height
              → outer page area scrolls

            This is required for ReceptionFooter to remain
            at the bottom of a short Reception page while
            staying after all Reception content on a long
            mobile page.
        ================================================= */}

        <div
          style={{
            width: "100%",

            minWidth: 0,

            minHeight: 0,

            boxSizing: "border-box",

            display: "flex",

            flexDirection: "column",

            flex: constrainPageToViewport
              ? "1 1 0"
              : "1 0 auto",

            overflow: constrainPageToViewport
              ? "hidden"
              : undefined,
          }}
        >
          {children}


        </div>
      </div>
      {notificationOpen && notificationInbox && (
        <div
          className="pr-notification-page-v2"
          role="region"
          aria-label="Notification Center"
          style={{
            flex: "1 1 0",
            minHeight: 0,
            minWidth: 0,
            width: "100%",
            overflowY: "auto",
            overflowX: "hidden",
            boxSizing: "border-box",
            background: theme.colors.background.page,
            color: theme.colors.text.primary,
            "--pn-surface": theme.colors.background.surface,
            "--pn-muted-surface": theme.colors.background.surfaceMuted,
            "--pn-text": theme.colors.text.primary,
            "--pn-secondary": theme.colors.text.secondary,
            "--pn-border": theme.colors.border.default,
            "--pn-brand": theme.colors.brand.accent,
            "--pn-shadow": theme.components.card.shadow
          } as CSSProperties}
        >
          <NotificationCenter
            key={notificationInbox.scopeKey}
            api={notificationInbox.api}
            scopeKey={notificationInbox.scopeKey}
            onClose={closeNotifications}
            onUnreadCount={updateNotificationBadge}
          />
        </div>
      )}
    </main>
  );
}

// ============================================================
// END
// ============================================================
