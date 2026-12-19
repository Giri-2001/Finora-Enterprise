// PAISARULE R199S5
// Local release candidate.
// No production configuration changes.

import previous from "./worker.production.R198I.mjs";

import {
  createNativeSettingsRouter
} from "./nativeSettingsRouter.R199.mjs";

const handle = createNativeSettingsRouter({

  existingFetch:(request,env,ctx) =>
    previous.fetch(request,env,ctx)

});

export default Object.freeze({

  fetch(request,env,ctx) {
    return handle(request,env,ctx);
  }

});