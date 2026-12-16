import {
  nativeReceptionAvailable,
  nativeReceptionRequest
} from "./nativeReceptionTransport";

export async function readNativeVerifiedCloudSession():
  Promise<unknown> {

  if (!nativeReceptionAvailable()) {
    throw Error("NATIVE_CLOUD_ORIGIN_NOT_AUTHORIZED");
  }

  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(),
    15000
  );

  try {

    const response =
      await nativeReceptionRequest(
        "validate",
        controller.signal
      );

    if (controller.signal.aborted) {
      throw Error("CLOUD_SESSION_TIMEOUT");
    }

    if (response.status === 401) {
      throw Error("CLOUD_SESSION_INVALID");
    }

    if (response.status !== 200) {
      throw Error("CLOUD_STORAGE_UNAVAILABLE");
    }

    const data = await response.json();

    if (
      controller.signal.aborted ||
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      data.success !== true ||
      data.status !== "OWNER_SESSION_VALID" ||
      data.role !== "OWNER"
    ) {
      throw Error("INVALID_CLOUD_SESSION");
    }

    // Existing Customer transport performs the
    // exact owner/business/branch/binding comparison.

    return data;

  } finally {
    clearTimeout(timer);
  }
}