import { app, ipcMain } from "electron";
import {
  verifyPaisaruleAdminPin,
  disconnectPaisaruleAdmin,
  isPaisaruleAdminAuthorized
} from "./paisaruleAdminPinSecurity.js";

// PAISARULE_R97_PIN_IPC

// PAISARULE C5-T2-R12-C
// Isolated local development registration administration.
// No FINORA production Admin IPC registration.

const CHANNEL =
  "finora:control-center:get-pending-registration-applications";

export function registerPaisaruleCloudOnlyHandlers(): void {
  if (
    app.isPackaged ||
    process.env.RAILWAY_PROJECT_ID ||
    process.env.PAISARULE_DEV_CONTROL_DIRECT_ENTRY !== "1" ||
    app.getName() !== "PAISARULE Developer Control Center"
  ) {
    throw new Error("PAISARULE_CLOUD_DEV_MODE_REQUIRED");
  }

  function isTrustedPaisaruleFrame(
    event: Electron.IpcMainInvokeEvent
  ): boolean {
    const frame = event.senderFrame;

    if (!frame || frame !== event.sender.mainFrame) {
      return false;
    }

    try {
      const origin = new URL(frame.url);
      return (
        origin.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(origin.hostname) &&
        origin.port === "5173" &&
        origin.pathname === "/control-center.html"
      );
    } catch {
      return false;
    }
  }

  ipcMain.handle(
    "paisarule:admin:verify-pin",
    async (event, pin: unknown) => {
      try {
        if (
          !isTrustedPaisaruleFrame(event) ||
          typeof pin !== "string"
        ) {
          return { success: false };
        }

        return {
          success: verifyPaisaruleAdminPin(pin)
        };
      } catch {
        return { success: false };
      }
    }
  );

  ipcMain.handle(
    "paisarule:admin:disconnect",
    async (event) => {
      if (!isTrustedPaisaruleFrame(event)) {
        return { success: false };
      }

      try {
        disconnectPaisaruleAdmin();
        return { success: true };
      } catch {
        return { success: false };
      }
    }
  );
  ipcMain.handle(CHANNEL, async (event) => {
    if (!isPaisaruleAdminAuthorized()) {
      return {
        success: false,
        error: "PAISARULE_ADMIN_LOCKED"
      };
    }
    try {
      const frame = event.senderFrame;

      if (!frame || frame !== event.sender.mainFrame) {
        throw new Error("UNTRUSTED_CONTROL_CENTER_FRAME");
      }

      const origin = new URL(frame.url);

      if (
        origin.protocol !== "http:" ||
        !["127.0.0.1", "localhost"].includes(origin.hostname) ||
        origin.port !== "5173" ||
        origin.pathname !== "/control-center.html"
      ) {
        throw new Error("UNTRUSTED_CONTROL_CENTER_ORIGIN");
      }

      const token =
        process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN;

      if (
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43,128}$/.test(token)
      ) {
        throw new Error("LOCAL_ADMIN_TOKEN_REQUIRED");
      }

      const response = await fetch(
        "http://127.0.0.1:55440/registration/admin/applications/pending",
        {
          method: "GET",
          redirect: "error",
          cache: "no-store",
          headers: {
            Authorization: `Bearer ${token}`
          },
          signal: AbortSignal.timeout(5000)
        }
      );

      if (!response.ok) {
        throw new Error("LOCAL_ADMIN_API_UNAVAILABLE");
      }

      const contentType =
        response.headers.get("content-type") || "";

      if (!contentType.includes("application/json")) {
        throw new Error("INVALID_ADMIN_CONTENT_TYPE");
      }

      const raw = await response.text();

      if (raw.length > 200000) {
        throw new Error("ADMIN_RESPONSE_TOO_LARGE");
      }

      const parsed: unknown = JSON.parse(raw);

      if (
        !parsed ||
        typeof parsed !== "object" ||
        !("success" in parsed) ||
        parsed.success !== true ||
        !("applications" in parsed) ||
        !Array.isArray(parsed.applications) ||
        parsed.applications.length > 100
      ) {
        throw new Error("INVALID_ADMIN_RESPONSE");
      }

      const valid = parsed.applications.every(
        (item: unknown) =>
          item !== null &&
          typeof item === "object" &&
          "businessName" in item &&
          typeof item.businessName === "string" &&
          "approvalStatus" in item &&
          item.approvalStatus === "PENDING" &&
          "remainingSeconds" in item &&
          typeof item.remainingSeconds === "number" &&
          Number.isFinite(item.remainingSeconds)
      );

      if (!valid) {
        throw new Error("INVALID_PENDING_RECORD");
      }

      return {
        success: true,
        data: {
          applications: parsed.applications
        }
      };
    } catch (error: unknown) {
      // PAISARULE C5-T2-R12-D2
      // Never expose raw stack traces, tokens or DB details.
      const safeCodes = new Set([
        "UNTRUSTED_CONTROL_CENTER_FRAME",
        "UNTRUSTED_CONTROL_CENTER_ORIGIN",
        "LOCAL_ADMIN_TOKEN_REQUIRED",
        "LOCAL_ADMIN_API_UNAVAILABLE",
        "INVALID_ADMIN_CONTENT_TYPE",
        "ADMIN_RESPONSE_TOO_LARGE",
        "INVALID_ADMIN_RESPONSE",
        "INVALID_PENDING_RECORD"
      ]);

      const code =
        error instanceof Error && safeCodes.has(error.message)
          ? error.message
          : "CLOUD_ADMIN_REQUEST_FAILED";

      return {
        success: false,
        error: code
      };
    }
  });

  // PAISARULE_C5_T2_R13_G3
  // Secure Review IPC contract.
  // Explicitly disabled: NO network request or database write.
  ipcMain.handle(
    "finora:control-center:review-registration-application",
    async (event, input: unknown) => {
    if (!isPaisaruleAdminAuthorized()) {
      return {
        success: false,
        error: "PAISARULE_ADMIN_LOCKED"
      };
    }
      try {
        const frame = event.senderFrame;

        if (!frame || frame !== event.sender.mainFrame) {
          return {
            success: false,
            error: "UNTRUSTED_CONTROL_CENTER_FRAME"
          };
        }

        const origin = new URL(frame.url);

        if (
          origin.protocol !== "http:" ||
          !["127.0.0.1", "localhost"].includes(origin.hostname) ||
          origin.port !== "5173" ||
          origin.pathname !== "/control-center.html"
        ) {
          return {
            success: false,
            error: "UNTRUSTED_CONTROL_CENTER_ORIGIN"
          };
        }

        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input)
        ) {
          return {
            success: false,
            error: "INVALID_REVIEW_REQUEST"
          };
        }

        const request = input as Record<string, unknown>;

        const uuid =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

        if (
          typeof request.registrationIntentId !== "string" ||
          !uuid.test(request.registrationIntentId) ||
          (request.decision !== "APPROVED" &&
           request.decision !== "REJECTED")
        ) {
          return {
            success: false,
            error: "INVALID_REVIEW_REQUEST"
          };
        }

        const reason =
          typeof request.reason === "string"
            ? request.reason.trim()
            : "";

        if (
          (request.decision === "REJECTED" &&
           (reason.length < 10 || reason.length > 500)) ||
          (request.decision === "APPROVED" && reason.length > 0)
        ) {
          return {
            success: false,
            error: "INVALID_REVIEW_REQUEST"
          };
        }

        // PAISARULE_C5_T2_R13_J5_C2
        // Explicitly gated local review transport only.
        // Both IPC and Admin Server activation remain OFF
        // unless independently enabled for isolated testing.
        const reviewTransportEnabled =
          process.platform === "win32" &&
          !app.isPackaged &&
          app.getName() === "PAISARULE Developer Control Center" &&
          process.env.PAISARULE_DEV_CONTROL_DIRECT_ENTRY === "1" &&
          process.env.PAISARULE_DEV_REVIEW_IPC_ENABLED === "1" &&
          process.env.PAISARULE_REGISTRATION_ADMIN_REVIEW_ENABLED === "1" &&
          !process.env.RAILWAY_PROJECT_ID &&
          !process.env.RAILWAY_ENVIRONMENT_ID &&
          !process.env.RAILWAY_SERVICE_ID;

        if (!reviewTransportEnabled) {
          return {
            success: false,
            error: "REVIEW_WRITE_DISABLED"
          };
        }

        const token =
          process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN;

        if (
          typeof token !== "string" ||
          !/^[A-Za-z0-9_-]{43,128}$/.test(token)
        ) {
          return {
            success: false,
            error: "LOCAL_ADMIN_TOKEN_REQUIRED"
          };
        }

        const payload = JSON.stringify({
          registrationIntentId: request.registrationIntentId,
          decision: request.decision,
          ...(request.decision === "REJECTED"
            ? { reason }
            : {})
        });

        const response = await fetch(
          "http://127.0.0.1:55440/registration/admin/applications/review",
          {
            method: "POST",
            redirect: "error",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              Accept: "application/json"
            },
            body: payload,
            signal: AbortSignal.timeout(5000)
          }
        );

        if (!response.ok) {
          return {
            success: false,
            error: "LOCAL_REVIEW_API_UNAVAILABLE"
          };
        }

        const contentType =
          response.headers.get("content-type") || "";

        if (!contentType.includes("application/json")) {
          return {
            success: false,
            error: "INVALID_REVIEW_RESPONSE"
          };
        }

        const raw = await response.text();

        if (raw.length > 4096) {
          return {
            success: false,
            error: "INVALID_REVIEW_RESPONSE"
          };
        }

        const parsed: unknown = JSON.parse(raw);

        if (
          !parsed ||
          typeof parsed !== "object" ||
          !("success" in parsed) ||
          parsed.success !== true ||
          !("registrationIntentId" in parsed) ||
          parsed.registrationIntentId !== request.registrationIntentId ||
          !("status" in parsed) ||
          parsed.status !== request.decision ||
          !("reviewedAt" in parsed) ||
          typeof parsed.reviewedAt !== "string" ||
          !Number.isFinite(Date.parse(parsed.reviewedAt))
        ) {
          return {
            success: false,
            error: "INVALID_REVIEW_RESPONSE"
          };
        }

        return {
          success: true,
          data: {
            registrationIntentId: parsed.registrationIntentId,
            status: parsed.status,
            reviewedAt: parsed.reviewedAt
          }
        };
      } catch {
        return {
          success: false,
          error: "CLOUD_REVIEW_REQUEST_FAILED"
        };
      }
    }
  );


  // PAISARULE_C5_T2_R13_I5
  // Read-only History: isolated authenticated Admin API.
  ipcMain.handle(
    "finora:control-center:get-registration-review-history",
    async (event, input: unknown) => {
    if (!isPaisaruleAdminAuthorized()) {
      return {
        success: false,
        error: "PAISARULE_ADMIN_LOCKED"
      };
    }
      try {
        const frame = event.senderFrame;

        if (!frame || frame !== event.sender.mainFrame) {
          throw new Error("UNTRUSTED_CONTROL_CENTER_FRAME");
        }

        const origin = new URL(frame.url);

        if (
          origin.protocol !== "http:" ||
          !["127.0.0.1", "localhost"].includes(origin.hostname) ||
          origin.port !== "5173" ||
          origin.pathname !== "/control-center.html"
        ) {
          throw new Error("UNTRUSTED_CONTROL_CENTER_ORIGIN");
        }

        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input)
        ) {
          throw new Error("INVALID_HISTORY_REQUEST");
        }

        const request = input as Record<string, unknown>;

        const allowedStatuses = [
          "ALL",
          "PENDING",
          "APPROVED",
          "REJECTED"
        ];

        if (
          typeof request.status !== "string" ||
          !allowedStatuses.includes(request.status) ||
          typeof request.limit !== "number" ||
          !Number.isInteger(request.limit) ||
          request.limit < 1 ||
          request.limit > 100
        ) {
          throw new Error("INVALID_HISTORY_REQUEST");
        }

        const token =
          process.env.PAISARULE_REGISTRATION_ADMIN_LOCAL_TOKEN;

        if (
          typeof token !== "string" ||
          !/^[A-Za-z0-9_-]{43,128}$/.test(token)
        ) {
          throw new Error("LOCAL_ADMIN_TOKEN_REQUIRED");
        }

        const endpoint = new URL(
          "http://127.0.0.1:55440/registration/admin/applications/history"
        );

        endpoint.searchParams.set("status", request.status);
        endpoint.searchParams.set(
          "limit",
          String(request.limit)
        );

        const response = await fetch(endpoint.toString(), {
          method: "GET",
          redirect: "error",
          cache: "no-store",
          headers: {
            Authorization: `Bearer ${token}`
          },
          signal: AbortSignal.timeout(5000)
        });

        if (!response.ok) {
          throw new Error("LOCAL_HISTORY_API_UNAVAILABLE");
        }

        const contentType =
          response.headers.get("content-type") || "";

        if (!contentType.includes("application/json")) {
          throw new Error("INVALID_HISTORY_CONTENT_TYPE");
        }

        const raw = await response.text();

        if (raw.length > 200000) {
          throw new Error("HISTORY_RESPONSE_TOO_LARGE");
        }

        const parsed: unknown = JSON.parse(raw);

        if (
          !parsed ||
          typeof parsed !== "object" ||
          !("success" in parsed) ||
          parsed.success !== true ||
          !("applications" in parsed) ||
          !Array.isArray(parsed.applications) ||
          parsed.applications.length > request.limit ||
          !("count" in parsed) ||
          parsed.count !== parsed.applications.length ||
          !("status" in parsed) ||
          parsed.status !== request.status
        ) {
          throw new Error("INVALID_HISTORY_RESPONSE");
        }

        const uuid =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

        const valid = parsed.applications.every(
          (item: unknown) => {
            if (!item || typeof item !== "object") {
              return false;
            }

            const row = item as Record<string, unknown>;

            return (
              typeof row.registrationIntentId === "string" &&
              uuid.test(row.registrationIntentId) &&
              typeof row.businessName === "string" &&
              typeof row.branchName === "string" &&
              typeof row.approvalStatus === "string" &&
              ["PENDING", "APPROVED", "REJECTED"]
                .includes(row.approvalStatus) &&
              typeof row.submittedAt === "string" &&
              typeof row.reviewDueAt === "string" &&
              (row.reviewedAt === null ||
                typeof row.reviewedAt === "string") &&
              (row.reviewedBy === null ||
                typeof row.reviewedBy === "string") &&
              (row.declineReason === null ||
                typeof row.declineReason === "string")
            );
          }
        );

        if (!valid) {
          throw new Error("INVALID_HISTORY_RECORD");
        }

        return {
          success: true,
          data: {
            applications: parsed.applications,
            count: parsed.count,
            status: parsed.status
          }
        };
      } catch (error: unknown) {
        const safeCodes = new Set([
          "UNTRUSTED_CONTROL_CENTER_FRAME",
          "UNTRUSTED_CONTROL_CENTER_ORIGIN",
          "INVALID_HISTORY_REQUEST",
          "LOCAL_ADMIN_TOKEN_REQUIRED",
          "LOCAL_HISTORY_API_UNAVAILABLE",
          "INVALID_HISTORY_CONTENT_TYPE",
          "HISTORY_RESPONSE_TOO_LARGE",
          "INVALID_HISTORY_RESPONSE",
          "INVALID_HISTORY_RECORD"
        ]);

        const code =
          error instanceof Error &&
          safeCodes.has(error.message)
            ? error.message
            : "CLOUD_HISTORY_REQUEST_FAILED";

        return {
          success: false,
          error: code
        };
      }
    }
  );
}