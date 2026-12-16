const ORIGIN = "https://paisarule.com";

const UPSTREAM = "https://api.paisarule.com";

const COOKIE = "__Host-paisarule_owner";

const DOMAIN = "PAISARULE_SETTINGS_GATEWAY_V1";

const ROUTES = new Set([
  "/owner/settings/business",
  "/owner/settings/branch",
  "/owner/settings/profile",
  "/owner/settings/numbering",
  "/owner/settings/gold-storage",
  "/owner/settings/gold-custody",
  "/owner/settings/gold-custody/release"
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
        "Vary":"Cookie"
      }
    }
  );

}

function cookieToken(request) {

  const matches = (
    request.headers.get("cookie") || ""
  ).split(";").map(value=>value.trim())
    .filter(value=>value.startsWith(COOKIE+"="));

  if(matches.length !== 1) {
    return null;
  }

  const token =
    matches[0].slice(COOKIE.length+1);

  return /^[a-f0-9]{64}$/.test(token)
    ? token
    : null;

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

export function createSettingsGateway({

  existingFetch,

  upstreamFetch = (input, init) =>
    globalThis.fetch(input, init)

}) {

  if(typeof existingFetch !== "function") {

    throw Error("EXISTING_GATEWAY_REQUIRED");

  }

  return async function handle(request,env,ctx) {

    const url = new URL(request.url);

    if(!ROUTES.has(url.pathname)) {

      return existingFetch(request,env,ctx);

    }

    if(
      url.origin !== ORIGIN ||
      url.search !== ""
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

      url.pathname === "/owner/settings/gold-custody/release" &&
      request.method !== "PUT"

    ) {

      const denied=response(
        405,"METHOD_NOT_ALLOWED"
      );

      denied.headers.set("Allow","PUT");

      return denied;
    }

    const origin =
      request.headers.get("origin");

    const site =
      request.headers.get("sec-fetch-site");

    if(
      (origin !== null && origin !== ORIGIN) ||
      (site !== null && site !== "same-origin") ||
      (request.method === "PUT" && origin !== ORIGIN)
    ) {

      return response(
        403,"CROSS_ORIGIN_REQUEST_DENIED"
      );

    }

    const token = cookieToken(request);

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
        url.pathname,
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
        UPSTREAM+url.pathname,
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

      return new Response(upstream.body,{
        status:upstream.status,
        headers:{
          "Content-Type":"application/json; charset=utf-8",
          "Cache-Control":"private, no-store, max-age=0",
          "X-Content-Type-Options":"nosniff",
          "Vary":"Cookie"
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