import locked from "./worker.production.R195.mjs";
import recovery from "./worker.production.R158.mjs";

// R196E: Release only the existing password reset route.
// All other traffic retains exact R195 behavior.

const HOST = "https://native-api.paisarule.com";

const RESET_PATH =
  "/native/v1/owner/auth/recovery/reset";

export default Object.freeze({

  async fetch(request, env = {}, ctx) {

    const url = new URL(request.url);

    if (
      url.origin === HOST &&
      url.pathname === RESET_PATH
    ) {
      return recovery.fetch(request, env, ctx);
    }

    return locked.fetch(request, env, ctx);
  }
});