"use strict";

const {
    validateUpdateIntent
} = require("./paisaruleAtomicCustomerUpdate.D521.js");

const ROUTE = "/owner/storage/customers/update";

const MAX_INTENT_BYTES = 1024;

function respond(res,status,data) {

    const body = JSON.stringify(data);

    res.writeHead(status,{
        "Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff",
        "Content-Length":Buffer.byteLength(body)
    });

    res.end(body);
}

function createCustomerUpdateHttp({
    repository,
    verifyGatewayRequest,
    resolveAuthorization,
    releaseApproved = false
} = {}) {

    if (
        !repository ||
        typeof repository.updateCustomer !== "function" ||
        typeof verifyGatewayRequest !== "function" ||
        typeof resolveAuthorization !== "function"
    ) {
        throw Error("CUSTOMER_WRITE_HTTP_DEPENDENCIES_REQUIRED");
    }

    async function handle(req,res) {

        const path =
            String(req.url || "").split("?")[0];

        if (path !== ROUTE) {
            return false;
        }

        if (releaseApproved !== true) {

            respond(res,503,{
                success:false,
                error:"CUSTOMER_WRITE_UNAVAILABLE"
            });

            return true;
        }

        if (req.method !== "POST") {

            respond(res,405,{
                success:false,
                error:"METHOD_NOT_ALLOWED"
            });

            return true;
        }

        if (req.url !== ROUTE) {

            respond(res,400,{
                success:false,
                error:"INVALID_REQUEST_ROUTE"
            });

            return true;
        }

        try {

            const contentType =
                String(req.headers?.["content-type"] || "")
                .split(";")[0]
                .trim()
                .toLowerCase();

            if (contentType !== "application/json") {

                respond(res,415,{
                    success:false,
                    error:"JSON_REQUIRED"
                });

                return true;
            }

            // The final Save body contains only
            // requestId, draftId and revision.
            // Original media uses a separate transport.

            const length = String(
                req.headers?.["content-length"] || ""
            );

            if (
                !/^[0-9]+$/.test(length) ||
                Number(length) < 1 ||
                Number(length) > MAX_INTENT_BYTES ||
                req.headers?.["transfer-encoding"]
            ) {

                respond(res,413,{
                    success:false,
                    error:"INVALID_SAVE_BODY_LENGTH"
                });

                return true;
            }

            let total = 0;
            const chunks = [];

            for await (const chunk of req) {

                const binary = Buffer.from(chunk);

                total += binary.length;

                if (total > MAX_INTENT_BYTES) {

                    respond(res,413,{
                        success:false,
                        error:"SAVE_INTENT_TOO_LARGE"
                    });

                    return true;
                }

                chunks.push(binary);
            }

            if (total !== Number(length)) {

                respond(res,400,{
                    success:false,
                    error:"BODY_LENGTH_MISMATCH"
                });

                return true;
            }

            const rawBody = Buffer.concat(chunks);

            // The trusted verifier MUST authenticate
            // method, route, token, timestamp, nonce,
            // and the exact raw body bytes.

            const verified =
                await verifyGatewayRequest(req,rawBody);

            if (verified !== true) {

                respond(res,403,{
                    success:false,
                    error:"GATEWAY_AUTHORIZATION_DENIED"
                });

                return true;
            }

            let intent;

            try {

                intent = validateUpdateIntent(
                    JSON.parse(rawBody.toString("utf8"))
                );

            } catch {

                respond(res,400,{
                    success:false,
                    error:"INVALID_CUSTOMER_UPDATE_INTENT"
                });

                return true;
            }

            // Authorization is derived from the verified
            // request, never from client tenant fields.

            const authority =
                await resolveAuthorization(req);

            if (!authority) {

                respond(res,401,{
                    success:false,
                    error:"CUSTOMER_SESSION_REQUIRED"
                });

                return true;
            }

            const result =
                await repository.updateCustomer(
                    authority,
                    intent
                );

            if (
                result?.success !== true ||
                result?.status !== "COMMITTED" ||
                typeof result.customerId !== "string" ||
                result.customerId !== intent.customerId
            ) {

                throw Error(
                    "CUSTOMER_COMMIT_NOT_CONFIRMED"
                );
            }

            respond(res,200,{
                success:true,
                status:"COMMITTED",
                customerId:result.customerId,
                requestId:intent.requestId,
                replayed:result.replayed === true
            });

            return true;

        } catch {

            // Do not leak SQL, credentials or stack traces.
            // A timeout is not proof that Save failed.

            if (!res.headersSent) {

                respond(res,503,{
                    success:false,
                    status:"RECONCILIATION_REQUIRED",
                    error:"CUSTOMER_UPDATE_NOT_CONFIRMED"
                });
            }

            return true;
        }
    }

    return Object.freeze({handle});
}

module.exports = Object.freeze({
    ROUTE,
    MAX_INTENT_BYTES,
    createCustomerUpdateHttp
});