"use strict";

// PAISARULE D521 TASK6 R10 A
// Original CustomerRepository transport boundary.
// No Customer business logic.
// No wallet or fee dependency.
// No write operations.
// Requires trusted gateway authorization.

const ROUTE = "/owner/storage/customers/read";

function createPaisaruleCustomerReadHttp({

    repository,

    verifyGatewayRequest

} = {}) {

    if (

        !repository ||

        typeof repository.getAll !== "function" ||

        typeof verifyGatewayRequest !== "function"

    ) {

        throw Error(
            "CUSTOMER_HTTP_DEPENDENCIES_REQUIRED"
        );
    }

    function respond(res,status,data) {

        const body = JSON.stringify(data);

        res.writeHead(status,{

            "Content-Type":
                "application/json; charset=utf-8",

            "Cache-Control":
                "no-store, private",

            "Pragma":
                "no-cache",

            "X-Content-Type-Options":
                "nosniff",

            "Referrer-Policy":
                "no-referrer",

            "Content-Length":
                Buffer.byteLength(body)

        });

        res.end(body);
    }

    function deny(res,status,error) {

        respond(res,status,{

            success:false,

            error

        });
    }

    async function handle(req,res) {

        if (typeof req.url !== "string") {

            return false;
        }

        const path = req.url.split("?")[0];

        if (path !== ROUTE) {

            return false;
        }

        if (req.method !== "GET") {

            deny(res,405,"METHOD_NOT_ALLOWED");

            return true;
        }

        try {

            const url = new URL(
                req.url,
                "https://api.paisarule.com"
            );

            const allowed = new Set([
                "id",
                "limit",
                "offset"
            ]);

            const query = {};

            for (
                const [key,value]
                of url.searchParams
            ) {

                if (

                    !allowed.has(key) ||

                    Object.hasOwn(query,key)

                ) {

                    deny(
                        res,
                        400,
                        "INVALID_CUSTOMER_QUERY"
                    );

                    return true;
                }

                if (key === "id") {

                    query.id = value;

                } else {

                    if (!/^\d{1,7}$/.test(value)) {

                        deny(
                            res,
                            400,
                            "INVALID_CUSTOMER_QUERY"
                        );

                        return true;
                    }

                    query[key] = Number(value);
                }
            }

            const authorization =
                req.headers?.authorization;

            if (

                typeof authorization !== "string" ||

                !/^Bearer [a-f0-9]{64}$/i.test(
                    authorization
                )

            ) {

                deny(res,401,"SESSION_REQUIRED");

                return true;
            }

            if (

                req.headers?.cookie !== undefined ||

                req.headers?.["transfer-encoding"] !==
                    undefined ||

                req.headers?.["content-encoding"] !==
                    undefined ||

                (

                    req.headers?.["content-length"] !==
                        undefined &&

                    req.headers["content-length"] !== "0"

                )

            ) {

                deny(
                    res,
                    400,
                    "INVALID_REQUEST"
                );

                return true;
            }

            // Mandatory authenticated gateway boundary.
            // No request can reach CustomerRepository
            // without successful verification.

            const trusted =
                await verifyGatewayRequest(req);

            if (trusted !== true) {

                deny(
                    res,
                    403,
                    "REQUEST_NOT_AUTHORIZED"
                );

                return true;
            }

            const result =
                await repository.getAll(

                    authorization,

                    query

                );

            if (

                result?.success !== true ||

                !Array.isArray(result.data)

            ) {

                throw Error(
                    "INVALID_CUSTOMER_STORAGE_RESULT"
                );
            }

            respond(res,200,{

                success:true,

                data:result.data,

                ...(Number.isSafeInteger(result.activeCustomerCount) &&
                    result.activeCustomerCount >= 0
                    ? {
                        activeCustomerCount:
                            result.activeCustomerCount
                    }
                    : {})

            });

            return true;

        } catch (error) {

            if (

                res.headersSent ||

                res.writableEnded

            ) {

                if (!res.writableEnded) {

                    res.destroy();
                }

                return true;
            }

            if (error?.statusCode === 401) {

                deny(
                    res,
                    401,
                    "SESSION_INVALID"
                );

            } else if (error?.statusCode === 400) {

                deny(
                    res,
                    400,
                    "INVALID_CUSTOMER_QUERY"
                );

            } else {

                deny(
                    res,
                    503,
                    "CUSTOMER_STORAGE_UNAVAILABLE"
                );
            }

            return true;
        }
    }

    return Object.freeze({

        handle

    });
}

module.exports = Object.freeze({

    createPaisaruleCustomerReadHttp

});