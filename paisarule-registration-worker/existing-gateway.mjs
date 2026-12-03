import registration from "./registration-original.mjs";

import {
  createPasswordSetupGateway
} from "./ownerPasswordSetupGateway.D521.mjs";

const passwordSetup=createPasswordSetupGateway();

export default {
  async fetch(request,env,ctx){

    const path=new URL(request.url).pathname;

    if(path==="/registration/owner/setup-password"){
      return passwordSetup(request,env);
    }

    return registration.fetch(request,env,ctx);
  }
};