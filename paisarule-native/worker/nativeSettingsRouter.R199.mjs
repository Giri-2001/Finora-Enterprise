import {
  createNativeSettingsGateway
} from "./nativeSettingsGateway.R199.mjs";

const HOST = "https://native-api.paisarule.com";
const PREFIX = "/native/v1/owner/settings";

const ROUTES = new Set([
  PREFIX + "/business",
  PREFIX + "/branch",
  PREFIX + "/profile",
  PREFIX + "/numbering"
]);

const GOLD_ROUTES = new Set([
  PREFIX + "/gold-storage",
  PREFIX + "/gold-custody"
]);

function failure(status,errorCode) {
  return new Response(
    JSON.stringify({success:false,errorCode}),
    {
      status,
      headers:{
        "Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"private, no-store",
        "X-Content-Type-Options":"nosniff"
      }
    }
  );
}

export function createNativeSettingsRouter({
  existingFetch,
  upstreamFetch
} = {}) {

  if(typeof existingFetch !== "function") {
    throw Error("EXISTING_NATIVE_WORKER_REQUIRED");
  }

  const gateway = createNativeSettingsGateway({
    existingFetch:async () =>
      failure(404,"ROUTE_NOT_FOUND"),
    ...(upstreamFetch ? {upstreamFetch} : {})
  });

  return async function handle(request,env={},ctx) {

    const url = new URL(request.url);

    const settingsPath =
      url.pathname === PREFIX ||
      url.pathname.startsWith(PREFIX + "/");

    // Preserve all existing non-Settings operations.
    if(!settingsPath) {
      return existingFetch(request,env,ctx);
    }

    if(
      url.origin !== HOST ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (
        !ROUTES.has(url.pathname) &&
        !GOLD_ROUTES.has(url.pathname)
      )
    ) {
      return failure(404,"ROUTE_NOT_FOUND");
    }

    const goldRoute = GOLD_ROUTES.has(url.pathname);

    if (
      goldRoute &&
      env.PAISARULE_NATIVE_GOLD_SETTINGS_RELEASE_APPROVED !== "1"
    ) {
      return failure(404,"ROUTE_NOT_FOUND");
    }

    if (
      url.pathname === PREFIX + "/gold-custody" &&
      request.method !== "GET"
    ) {
      return failure(405,"METHOD_NOT_ALLOWED");
    }

    if(!["GET","PUT"].includes(request.method)) {
      return failure(405,"METHOD_NOT_ALLOWED");
    }

    if(
      env.PAISARULE_NATIVE_ENABLED !== "1" ||
      env.PAISARULE_NATIVE_SETTINGS_RELEASE_APPROVED !== "1"
    ) {
      return failure(503,"NATIVE_SETTINGS_DISABLED");
    }

    try {
      return await gateway(request,env,ctx);
    } catch {
      return failure(503,"SETTINGS_SERVICE_UNAVAILABLE");
    }
  };
}