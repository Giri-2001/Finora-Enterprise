import original from "./original-worker.mjs";

import {

  createBrowserSessionGateway

} from "./ownerBrowserSessionGateway.D521.mjs";

const browserGateway=createBrowserSessionGateway({

  existingFetch:(request,env,ctx)=>

    original.fetch(request,env,ctx)

});

export default {

  fetch(request,env,ctx){

    return browserGateway(request,env,ctx);
  }
};