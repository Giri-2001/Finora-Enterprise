"use strict";

const {
  createBrandedResendTransport
} = require("./registrationBrandedResendTransport");

const KEY_PATTERN =
  /^paisarule\/owner-review\/v1\/(?:approved|rejected)\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function createIdempotentBrandedResendTransport({
  apiKey,
  fetchImpl = globalThis.fetch
} = {}) {

  if (typeof fetchImpl !== "function") {
    throw Error("FETCH_IMPLEMENTATION_REQUIRED");
  }

  async function sendMail(message) {

    const key = message && message.idempotencyKey;

    if (
      typeof key !== "string" ||
      !KEY_PATTERN.test(key)
    ) {
      return {
        accepted:false,
        status:"INVALID_MESSAGE",
        uncertain:false
      };
    }

    const {
      idempotencyKey,
      ...mail
    } = message;

    let conflict = false;

    // Create a separate transport for each call.
    // Concurrent requests cannot overwrite a shared key.

    const transport = createBrandedResendTransport({

      apiKey,

      fetchImpl:async(url,options)=>{

        if (
          url !== "https://api.resend.com/emails" ||
          options.method !== "POST"
        ) {
          throw Error("UNEXPECTED_PROVIDER_ENDPOINT");
        }

        const headers = new Headers(options.headers);

        headers.set("Idempotency-Key",key);

        const response = await fetchImpl(url,{
          ...options,
          headers
        });

        if (response && response.status === 409) {
          conflict = true;
        }

        return response;
      }
    });

    const result = await transport.sendMail(mail);

    // A conflict may indicate a request already in
    // progress or reuse with a different payload.
    // Never report it as a definitive non-delivery.

    if (conflict) {
      return {
        accepted:false,
        uncertain:true,
        status:"DELIVERY_UNCERTAIN"
      };
    }

    return result;
  }

  return Object.freeze({sendMail});
}

module.exports = Object.freeze({
  createIdempotentBrandedResendTransport
});