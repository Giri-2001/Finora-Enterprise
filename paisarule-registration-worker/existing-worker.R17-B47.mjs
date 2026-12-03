import previous from "./previous-owner-worker.D521.mjs";

import {
  createCustomerReadGateway
} from "./paisaruleCustomerReadGateway.D521.mjs";

const customerGateway =
  createCustomerReadGateway({

    existingFetch:(request,env,ctx)=>

      previous.fetch(request,env,ctx)

  });

export default {

  fetch(request,env,ctx){

    return customerGateway(request,env,ctx);
  }
};