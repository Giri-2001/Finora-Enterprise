import {
    createLoanDocumentStorageRuntime,
    isLoanDocumentStorageRoute
} from "./paisaruleLoanDocumentStorageRuntime.D521.mjs";

export {LoanDocumentStorageNonceD521}
    from "./paisaruleLoanDocumentStorageRuntime.D521.mjs";

const PR_LOAN_DOCUMENT_STORAGE_SOURCE_APPROVED=false;

import {
    createPrivatePhotoGateway
} from "./paisarulePrivatePhotoGateway.D521.mjs";

import {
    createMediaGatewayRuntime
} from "./paisaruleMediaGatewayRuntime.D521.mjs";

import {
  createCustomerWriteGateway,
  isCustomerWriteRoute
} from "./paisaruleCustomerWriteGateway.D521.mjs";

const customerWriteFetch = createCustomerWriteGateway();

// PAISARULE D521 TASK H LOAN DRAFT GATEWAY
import {
    createLoanDraftGateway,
    isLoanDraftRoute
} from "./paisaruleLoanDraftGateway.D521.mjs";

const loanDraftFetch = createLoanDraftGateway();

import previousWorker from "./existing-worker.R53.mjs";

import {
  createSettingsGateway
} from "./paisaruleSettingsGateway.D521.mjs";

if (
  !previousWorker ||
  typeof previousWorker.fetch !== "function"
) {

  throw Error("EXISTING_WORKER_FETCH_REQUIRED");

}

const settingsFetch = createSettingsGateway({

  existingFetch(request,env,ctx) {

    return previousWorker.fetch(
      request,env,ctx
    );

  }

});

const previousMediaFallback = {

  ...previousWorker,

  fetch(request,env,ctx) {

    const url = new URL(request.url);

    if (isCustomerWriteRoute(url.pathname)) {

      return customerWriteFetch(request,env);

    }

    // All existing routes retain their previous handling.
    return settingsFetch(
      request,env,ctx
    );

  }

};

const mediaRuntimeFetch=createMediaGatewayRuntime({

    existingFetch(request,env,ctx) {

        return previousMediaFallback.fetch(

            request,env,ctx

        );
    }

});

const previousPhotoFallback = {

    ...previousMediaFallback,

    fetch(request,env,ctx) {

        return mediaRuntimeFetch(

            request,env,ctx

        );
    }

};

const privatePhotoFetch=createPrivatePhotoGateway({

    existingFetch(request,env,ctx) {

        return previousPhotoFallback.fetch(

            request,env,ctx

        );
    }

});

export default {

    ...previousPhotoFallback,

    fetch(request,env,ctx) {

        if(isLoanDocumentStorageRoute(new URL(request.url).pathname)){
            const runtime=createLoanDocumentStorageRuntime({
                env,
                sourceApproved:PR_LOAN_DOCUMENT_STORAGE_SOURCE_APPROVED
            });
            return runtime.handle(request);
        }

        if(isLoanDraftRoute(new URL(request.url).pathname)){

            return loanDraftFetch(request,env);
        }

        return privatePhotoFetch(request,env,ctx);
    }

};