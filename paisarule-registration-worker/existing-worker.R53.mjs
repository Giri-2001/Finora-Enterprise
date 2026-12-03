
import existing from "./existing-worker.R17-B47.mjs";

import { createOwnerLoginGateway as factory0 } from "./ownerRecoveryForwarder0.D521.mjs";
import { createOwnerLoginGateway as factory1 } from "./ownerRecoveryForwarder1.D521.mjs";
import { createOwnerLoginGateway as factory2 } from "./ownerRecoveryForwarder2.D521.mjs";

const RECOVERY = new Map([
  ["/owner/auth/recovery/request",factory0()],
  ["/owner/auth/recovery/verify",factory1()],
  ["/owner/auth/recovery/reset",factory2()],
]);

export default {

  async fetch(request,env,ctx) {

    const url = new URL(request.url);

    const handler = RECOVERY.get(url.pathname);

    if (handler) {

      return handler(request,env);

    }

    if (
      url.pathname.startsWith(
        "/owner/auth/recovery/"
      )
    ) {

      return new Response(
        JSON.stringify({status:"INVALID_REQUEST"}),
        {
          status:404,
          headers:{
            "content-type":"application/json",
            "cache-control":"no-store"
          }
        }
      );

    }

    return existing.fetch(request,env,ctx);

  }

};
