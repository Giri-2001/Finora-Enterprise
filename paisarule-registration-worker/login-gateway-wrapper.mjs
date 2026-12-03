import existing from "./existing-gateway.mjs";

import {
  createOwnerLoginGateway
} from "./ownerLoginGateway.D521.mjs";

const ownerLogin=createOwnerLoginGateway();

export default {
  async fetch(request,env,ctx){

    const path=new URL(request.url).pathname;

    if(path==="/owner/auth/login"){
      return ownerLogin(request,env);
    }

    return existing.fetch(request,env,ctx);
  }
};