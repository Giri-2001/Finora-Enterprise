type Operation =
  "validate" | "touch" | "logout";

type NativeReceptionBridge = Readonly<{
  validate: () => Promise<unknown>;
  touch: () => Promise<unknown>;
  logout: () => Promise<unknown>;
}>;

function getBridge(): NativeReceptionBridge | null {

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
      paisaruleNativeReception?: NativeReceptionBridge;
    }
  ).paisaruleNativeReception;

  if (
    !bridge ||
    typeof bridge.validate !== "function" ||
    typeof bridge.touch !== "function" ||
    typeof bridge.logout !== "function"
  ) {
    return null;
  }

  return bridge;
}

export function nativeReceptionAvailable(): boolean {
  return getBridge() !== null;
}

function unavailable(): Response {

  return new Response(
    JSON.stringify({
      success: false,
      status: "SESSION_UNAVAILABLE"
    }),
    {
      status: 503,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function nativeReceptionRequest(
  operation: Operation,
  signal: AbortSignal
): Promise<Response> {

  const bridge = getBridge();

  if (
    !bridge ||
    signal.aborted ||
    !["validate", "touch", "logout"].includes(operation)
  ) {
    return unavailable();
  }

  let abortHandler: (() => void) | undefined;

  try {

    const aborted = new Promise<never>((_, reject) => {

      abortHandler = () =>
        reject(Error("REQUEST_ABORTED"));

      signal.addEventListener(
        "abort",
        abortHandler,
        { once: true }
      );
    });

    const raw = await Promise.race([
      bridge[operation](),
      aborted
    ]);

    if (
      signal.aborted ||
      !raw ||
      typeof raw !== "object"
    ) {
      return unavailable();
    }

    const data = raw as Record<string, unknown>;

    if (
      "sessionToken" in data ||
      "bearerToken" in data ||
      "authorizationToken" in data ||
      "authorization" in data
    ) {
      return unavailable();
    }

    const reply = (
      status: number,
      payload: object
    ) => new Response(
      JSON.stringify(payload),
      {
        status,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store"
        }
      }
    );

    if (data.success !== true) {

      if (
        operation !== "logout" &&
        data.status === "SESSION_INVALID"
      ) {
        return reply(401, {
          success: false,
          status: "SESSION_INVALID"
        });
      }

      // A missing or uncertain local session
      // is not proof of server-side logout.

      return unavailable();
    }

    if (operation === "logout") {

      return data.status === "OWNER_LOGGED_OUT"
        ? reply(200, {
            success: true,
            status: "OWNER_LOGGED_OUT"
          })
        : unavailable();
    }

    const expected =
      operation === "validate"
        ? "OWNER_SESSION_VALID"
        : "OWNER_SESSION_RENEWED";

    if (
      data.status !== expected ||
      data.role !== "OWNER"
    ) {
      return unavailable();
    }

    // Preserve existing Reception verification.
    // No identity or bearer credential is invented.

    return reply(200, {
      success: true,
      status: expected,
      role: "OWNER",

      ownerId: data.ownerId,
      businessId: data.businessId,
      branchId: data.branchId,
      binding: data.binding,

      username: data.username,
      ownerName: data.ownerName,
      businessName: data.businessName,
      branchName: data.branchName,

      loginAt: data.loginAt,
      databaseNow: data.databaseNow,
      expiresAt: data.expiresAt
    });

  } catch {

    return unavailable();

  } finally {

    if (abortHandler) {
      signal.removeEventListener(
        "abort",
        abortHandler
      );
    }
  }
}