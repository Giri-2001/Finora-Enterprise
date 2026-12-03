import existing
  from "./login-gateway-wrapper.mjs";

import {
  createOwnerSessionGateway
} from "./ownerSessionGateway.D521.mjs";

const sessionGateway=createOwnerSessionGateway();

const sessionRoutes=new Set([

  "/owner/auth/session",

  "/owner/auth/session/touch",

  "/owner/auth/session/logout"
]);

export default {

  async fetch(request,env,ctx){

    const path=new URL(request.url).pathname;

    if(sessionRoutes.has(path)){

      return sessionGateway(request);
    }

    return existing.fetch(request,env,ctx);
  }
};