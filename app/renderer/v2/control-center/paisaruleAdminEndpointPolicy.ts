/*
 * PAISARULE D94
 * Cloud Admin API endpoint policy.
 *
 * Pure configuration only.
 * Does not send requests, store tokens or enable APIs.
 */

export type AdminApiContext = Readonly<{
  mode: "LOCAL_TEST" | "CLOUD" | "DENIED";
  origin: string | null;
  apiPrefix: string | null;
  cloudReady: boolean;
}>;

export function resolveAdminApiContext(
  pageOrigin: string
): AdminApiContext {
  let url: URL;

  try {
    url = new URL(pageOrigin);
  } catch {
    return {
      mode: "DENIED",
      origin: null,
      apiPrefix: null,
      cloudReady: false
    };
  }

  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    return {
      mode: "DENIED",
      origin: null,
      apiPrefix: null,
      cloudReady: false
    };
  }

  const isLocal =
    url.protocol === "http:" &&
    url.port === "5173" &&
    (
      url.hostname === "127.0.0.1" ||
      url.hostname === "localhost"
    );

  if (isLocal) {
    return {
      mode: "LOCAL_TEST",
      origin: "http://127.0.0.1:43187",
      apiPrefix: "/admin/local/v1",
      cloudReady: false
    };
  }

  const isCloud =
    url.protocol === "https:" &&
    url.hostname === "durgiri.admin.paisarule.com" &&
    !url.port;

  if (isCloud) {
    return {
      mode: "CLOUD",
      origin: url.origin,
      apiPrefix: "/admin/cloud/v1",
      cloudReady: false
    };
  }

  return {
    mode: "DENIED",
    origin: null,
    apiPrefix: null,
    cloudReady: false
  };
}

export function requireCloudAdminReady(
  context: AdminApiContext
): string {
  if (
    context.mode !== "CLOUD" ||
    context.cloudReady !== true ||
    context.origin !==
      "https://durgiri.admin.paisarule.com" ||
    context.apiPrefix !== "/admin/cloud/v1"
  ) {
    throw new Error("CLOUD_ADMIN_BACKEND_NOT_READY");
  }

  return context.origin + context.apiPrefix;
}