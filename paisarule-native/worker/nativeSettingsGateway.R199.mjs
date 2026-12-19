// PAISARULE R199S4
// Local native Settings gateway candidate.
// Not mounted and not approved for production.
// Existing Website and Railway Settings logic preserved.

const ORIGIN = "https://native-api.paisarule.com";

const UPSTREAM = "https://api.paisarule.com";

const PREFIX = "/native/v1";

const DOMAIN = "PAISARULE_SETTINGS_GATEWAY_V1";

const ROUTES = new Set([
  "/owner/settings/business",
  "/owner/settings/branch",
  "/owner/settings/profile",
  "/owner/settings/numbering"
]);

// PAISARULE R199S41A
const GOLD_ROUTES = new Set([
  "/owner/settings/gold-storage",
  "/owner/settings/gold-custody"
]);

const PHOTO_LIMIT = 22 * 1024 * 1024;
const SMALL_LIMIT = 32 * 1024;

const encoder = new TextEncoder();

function hex(bytes) {

  return Array.from(
    new Uint8Array(bytes),
    byte => byte.toString(16).padStart(2,"0")
  ).join("");

}

function response(status,code) {

  return new Response(
    JSON.stringify({
      success:false,
      errorCode:code
    }),
    {
      status,
      headers:{
        "Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"private, no-store, max-age=0",
        "X-Content-Type-Options":"nosniff",
        "Vary":"Authorization"
      }
    }
  );

}

function validIp(value) {

  if (
    typeof value !== "string" ||
    value.length > 45 ||
    value.includes(",") ||
    value.trim() !== value
  ) {
    return false;
  }

  if (value.includes(":")) {

    if (!/^[0-9a-f:.]+$/i.test(value)) {
      return false;
    }

    try {
      new URL("http://[" + value + "]/");
      return true;
    } catch {
      return false;
    }
  }

  const parts = value.split(".");

  return (
    parts.length === 4 &&
    parts.every(part =>
      /^(0|[1-9][0-9]{0,2})$/.test(part) &&
      Number(part) <= 255
    )
  );
}

function nativeToken(request) {

  const authorization =
    request.headers.get("authorization") || "";

  const match =
    /^Bearer ([a-f0-9]{64})$/.exec(authorization);

  return match ? match[1] : null;
}

async function readBody(request,limit) {

  const length =
    request.headers.get("content-length");

  if (
    length !== null &&
    (
      !/^\d+$/.test(length) ||
      Number(length) > limit
    )
  ) {

    throw Error("REQUEST_BODY_TOO_LARGE");

  }

  if (!request.body) {

    return new Uint8Array(0);

  }

  const reader = request.body.getReader();

  const chunks = [];
  let size = 0;

  try {

    while(true) {

      const {done,value} =
        await reader.read();

      if(done) break;

      size += value.byteLength;

      if(size > limit) {

        await reader.cancel();

        throw Error("REQUEST_BODY_TOO_LARGE");

      }

      chunks.push(value);

    }

  } finally {

    reader.releaseLock();

  }

  if (
    length !== null &&
    size !== Number(length)
  ) {

    throw Error("REQUEST_LENGTH_MISMATCH");

  }

  const result = new Uint8Array(size);

  let offset = 0;

  for(const chunk of chunks) {

    result.set(chunk,offset);
    offset += chunk.byteLength;

  }

  return result;

}

async function readSettingsResponse(upstream,limit) {

  const declared = upstream.headers.get("content-length");

  if (
    declared !== null &&
    (
      !/^\d+$/.test(declared) ||
      Number(declared) > limit
    )
  ) {
    if (upstream.body) {
      void upstream.body.cancel().catch(() => {});
    }

    throw Error("SETTINGS_RESPONSE_TOO_LARGE");
  }

  if (!upstream.body) {
    throw Error("INVALID_SETTINGS_RESPONSE");
  }

  const reader = upstream.body.getReader();

  const chunks = [];

  let size = 0;
  let timer;

  const timeout = new Promise((_,reject) => {

    timer = setTimeout(
      () => reject(Error("SETTINGS_RESPONSE_TIMEOUT")),
      30000
    );
  });

  try {

    while (true) {

      const part = await Promise.race([
        reader.read(),
        timeout
      ]);

      if (part.done) break;

      size += part.value.byteLength;

      if (size > limit) {
        throw Error("SETTINGS_RESPONSE_TOO_LARGE");
      }

      chunks.push(part.value);
    }

    const bytes = new Uint8Array(size);

    let offset = 0;

    for (const chunk of chunks) {
      bytes.set(chunk,offset);
      offset += chunk.byteLength;
    }

    return bytes;

  } finally {

    clearTimeout(timer);

    void reader.cancel().catch(() => {});

    reader.releaseLock();
  }
}

export function createNativeSettingsGateway({

  existingFetch,

  upstreamFetch = (input, init) =>
    globalThis.fetch(input, init)

}) {

  if(typeof existingFetch !== "function") {

    throw Error("EXISTING_GATEWAY_REQUIRED");

  }

  return async function handle(request,env,ctx) {

    const url = new URL(request.url);

    const route = url.pathname.startsWith(PREFIX + "/")
      ? url.pathname.slice(PREFIX.length)
      : "";

    const goldRoute = GOLD_ROUTES.has(route);

    // Gold custody release is outside this release.
    if (route === "/owner/settings/gold-custody/release") {
      return response(404,"ROUTE_NOT_FOUND");
    }

    if (!ROUTES.has(route) && !goldRoute) {
      return existingFetch(request,env,ctx);
    }

    if (
      goldRoute &&
      env?.PAISARULE_NATIVE_GOLD_SETTINGS_RELEASE_APPROVED !== "1"
    ) {
      return response(404,"ROUTE_NOT_FOUND");
    }

    if (
      goldRoute &&
      env?.PAISARULE_NATIVE_ENABLED !== "1"
    ) {
      return response(503,"NATIVE_SETTINGS_DISABLED");
    }

    if(
      url.origin !== ORIGIN ||
      url.search !== "" || url.hash || url.username || url.password
    ) {

      return response(
        400,"INVALID_SETTINGS_ROUTE"
      );

    }

    if(
      request.method !== "GET" &&
      request.method !== "PUT"
    ) {

      const denied = response(
        405,"METHOD_NOT_ALLOWED"
      );

      denied.headers.set("Allow","GET, PUT");

      return denied;

    }


    if (

      route === "/owner/settings/gold-custody" &&
      request.method !== "GET"

    ) {

      const denied=response(
        405,"METHOD_NOT_ALLOWED"
      );

      denied.headers.set("Allow","GET");

      return denied;
    }

    // Native-only ingress. Browser cookie authority
    // remains in the untouched Website gateway.

    for (const header of [
      "cookie",
      "origin",
      "referer",
      "sec-fetch-site",
      "cf-worker",
      "content-encoding",
      "transfer-encoding",
      "x-paisarule-settings-time",
      "x-paisarule-settings-nonce",
      "x-paisarule-settings-body-sha256",
      "x-paisarule-settings-signature"
    ]) {
      if (request.headers.has(header)) {
        return response(403,"INGRESS_DENIED");
      }
    }

    if (
      !request.cf ||
      typeof request.cf.colo !== "string" ||
      !/^[A-Z]{3}$/.test(request.cf.colo) ||
      !validIp(request.headers.get("CF-Connecting-IP"))
    ) {
      return response(403,"UNVERIFIED_INGRESS");
    }

    if (
      env?.PAISARULE_NATIVE_SETTINGS_RELEASE_APPROVED !== "1"
    ) {
      return response(503,"NATIVE_SETTINGS_DISABLED");
    }

    const token = nativeToken(request);

    if(!token) {

      return response(
        401,"AUTHENTICATED_OWNER_REQUIRED"
      );

    }

    const secret =
      env?.PAISARULE_SETTINGS_GATEWAY_SECRET_HEX;

    let runtimeStage = "SECRET_VALIDATION";

    if(
      typeof secret !== "string" ||
      !/^[a-f0-9]{64}$/i.test(secret)
    ) {

      console.error(
        "PAISARULE_SETTINGS_RUNTIME_FAILURE",
        JSON.stringify({
          stage:"SECRET_VALIDATION",
          present:typeof secret === "string",
          validFormat:false
        })
      );

      return response(
        503,"SETTINGS_SERVICE_UNAVAILABLE"
      );

    }

    const method = request.method;

    let body = new Uint8Array(0);

    try {

      if(method === "PUT") {

        const contentType = (
          request.headers.get("content-type") || ""
        ).split(";")[0].trim().toLowerCase();

        if(contentType !== "application/json") {

          return response(
            415,"JSON_CONTENT_REQUIRED"
          );

        }

        const limit = (
          url.pathname.endsWith("/branch") ||
          url.pathname.endsWith("/profile")
        ) ? PHOTO_LIMIT : SMALL_LIMIT;

        body = await readBody(request,limit);

      } else if(request.body !== null) {

        return response(
          400,"UNEXPECTED_GET_BODY"
        );

      }

    } catch(error) {

      return response(
        error.message === "REQUEST_BODY_TOO_LARGE"
          ? 413 : 400,
        error.message === "REQUEST_BODY_TOO_LARGE"
          ? "REQUEST_BODY_TOO_LARGE"
          : "INVALID_REQUEST_BODY"
      );

    }

    try {

      runtimeStage = "AUTHORIZATION_BUILD";

      const authorization = "Bearer "+token;

      const timestamp = String(Date.now());

      runtimeStage = "NONCE_GENERATION";

      const nonce = hex(
        crypto.getRandomValues(
          new Uint8Array(16)
        )
      );

      runtimeStage = "BODY_DIGEST";

      const bodyHash = hex(
        await crypto.subtle.digest(
          "SHA-256",body
        )
      );

      const canonical = JSON.stringify([
        DOMAIN,
        method,
        route,
        authorization,
        timestamp,
        nonce,
        bodyHash
      ]);

      const secretBytes = Uint8Array.from(
        secret.match(/.{2}/g),
        value=>parseInt(value,16)
      );

      runtimeStage = "HMAC_KEY_IMPORT";

      const key = await crypto.subtle.importKey(
        "raw",
        secretBytes,
        {
          name:"HMAC",
          hash:"SHA-256"
        },
        false,
        ["sign"]
      );

      runtimeStage = "HMAC_SIGN";

      const signature = hex(
        await crypto.subtle.sign(
          "HMAC",
          key,
          encoder.encode(canonical)
        )
      );

      const headers = {

        "Authorization":authorization,

        "Accept":"application/json",

        "X-Paisarule-Settings-Time":
          timestamp,

        "X-Paisarule-Settings-Nonce":
          nonce,

        "X-Paisarule-Settings-Body-Sha256":
          bodyHash,

        "X-Paisarule-Settings-Signature":
          signature

      };

      runtimeStage = "REQUEST_INITIALIZATION";

      const init = {

        method,
        headers,
        redirect:"manual",
        signal:AbortSignal.timeout(30000)

      };

      if(method === "PUT") {

        headers["Content-Type"] =
          "application/json";

        init.body = body;

      }

      runtimeStage = "UPSTREAM_FETCH";

      const upstream = await upstreamFetch(
        UPSTREAM+route,
        init
      );

      // PAISARULE_R88_R9:
      // Never follow upstream redirects.
      // Preserve fail-closed credential protection.

      if (
        upstream.status >= 300 &&
        upstream.status < 400
      ) {

        console.error(
          "PAISARULE_SETTINGS_RUNTIME_FAILURE",
          JSON.stringify({
            stage:"UPSTREAM_REDIRECT_DENIED",
            status:upstream.status
          })
        );

        return response(
          503,"SETTINGS_SERVICE_UNAVAILABLE"
        );

      }

      if(
        ![200,400,401,403,405,409,413,415,503]
          .includes(upstream.status)
      ) {

        console.error(
          "PAISARULE_SETTINGS_RUNTIME_FAILURE",
          JSON.stringify({
            stage:"UPSTREAM_STATUS",
            status:upstream.status
          })
        );

        return response(
          503,"SETTINGS_SERVICE_UNAVAILABLE"
        );

      }

      runtimeStage = "UPSTREAM_CONTENT_TYPE";

      const upstreamType = (
        upstream.headers.get("content-type") || ""
      ).split(";")[0].trim().toLowerCase();

      if(upstreamType !== "application/json") {

        return response(
          503,"INVALID_SETTINGS_RESPONSE"
        );

      }

      runtimeStage = "UPSTREAM_RESPONSE";

      const responseLimit =
        route === "/owner/settings/gold-custody"
          ? 8 * 1024 * 1024
          : route === "/owner/settings/gold-storage"
            ? 1024 * 1024
            : route.endsWith("/branch") ||
              route.endsWith("/profile")
                ? 24 * 1024 * 1024
                : SMALL_LIMIT;

      const responseBytes =
        await readSettingsResponse(
          upstream,responseLimit
        );

      return new Response(responseBytes,{
        status:upstream.status,
        headers:{
          "Content-Type":"application/json; charset=utf-8",
          "Cache-Control":"private, no-store, max-age=0",
          "X-Content-Type-Options":"nosniff",
          "Vary":"Authorization"
        }
      });

    } catch (error) {

      const errorName =
        typeof error?.name === "string" &&
        /^[A-Za-z]{1,40}$/.test(error.name)
          ? error.name
          : "UnknownError";

      console.error(
        "PAISARULE_SETTINGS_RUNTIME_FAILURE",
        JSON.stringify({
          stage:runtimeStage,
          errorName
        })
      );

      return response(
        503,"SETTINGS_SERVICE_UNAVAILABLE"
      );

    }

  };

}