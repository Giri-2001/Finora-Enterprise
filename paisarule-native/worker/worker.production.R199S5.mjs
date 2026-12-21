import { createNativeCustomerPhotoConnection } from "./nativeCustomerPhotoConnection.T3R18.mjs";
// PAISARULE R199S5
// Local release candidate.
// No production configuration changes.

import previous from "./worker.production.R198I.mjs";
import { createNativeCustomerReadGateway } from "./nativeCustomerReadGateway.T3R10.mjs";

import {
  createNativeSettingsRouter
} from "./nativeSettingsRouter.R199.mjs";

const settingsHandle = createNativeSettingsRouter({

  existingFetch:(request,env,ctx) =>
    previous.fetch(request,env,ctx)

});

const customerReadHandle = createNativeCustomerReadGateway({existingFetch:settingsHandle});
const handle = createNativeCustomerPhotoConnection({existingFetch:customerReadHandle});

export default Object.freeze({

  fetch(request,env,ctx) {
    return handle(request,env,ctx);
  }

});