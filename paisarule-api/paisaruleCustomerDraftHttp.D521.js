"use strict";

const ROUTES = new Map([

    ["/owner/storage/customers/draft/patch","savePatch"],

    ["/owner/storage/customers/draft/recover","recoverDraft"],

    ["/owner/storage/customers/draft/discover","discoverDrafts"],
    ["/owner/storage/customers/draft/cancel","cancelDraft"],
    ["/owner/storage/customers/draft/edit/start","startEditDraft"],
    ["/owner/storage/customers/draft/edit/recover","recoverEditDraft"],
    ["/owner/storage/customers/draft/edit/discover","discoverEditDrafts"]

]);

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

function createCustomerDraftHttp({

    repository,

    verifyGatewayRequest,

    resolveAuthorization,

    releaseApproved=false

} = {}) {

    if (
        !repository ||
        typeof repository.savePatch !== "function" ||
        typeof repository.recoverDraft !== "function" ||
        typeof repository.discoverDrafts !== "function" ||
        typeof repository.cancelDraft !== "function" ||
        typeof repository.startEditDraft !== "function" ||
        typeof repository.recoverEditDraft !== "function" ||
        typeof repository.discoverEditDrafts !== "function" ||
        typeof verifyGatewayRequest !== "function" ||
        typeof resolveAuthorization !== "function"
    ) {

        throw Error("DRAFT_HTTP_DEPENDENCIES_REQUIRED");
    }

    async function handle(req,res) {

        const path =
            String(req.url || "").split("?")[0];

        const operation = ROUTES.get(path);

        if (!operation) {
            return false;
        }

        if (releaseApproved !== true) {

            respond(res,503,{

                success:false,

                error:"CUSTOMER_DRAFT_UNAVAILABLE"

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

        if (req.url !== path) {

            respond(res,400,{

                success:false,

                error:"INVALID_DRAFT_ROUTE"

            });

            return true;
        }

        const limit =
            operation === "savePatch" ? 4096 : 1024;

        try {

            const contentType = String(
                req.headers?.["content-type"] || ""
            ).split(";")[0].trim().toLowerCase();

            if (contentType !== "application/json") {

                respond(res,415,{
                    success:false,
                    error:"JSON_REQUIRED"
                });

                return true;
            }

            const length = String(
                req.headers?.["content-length"] || ""
            );

            if (
                !/^[0-9]+$/.test(length) ||
                Number(length)<1 ||
                Number(length)>limit ||
                req.headers?.["transfer-encoding"]
            ) {

                respond(res,413,{
                    success:false,
                    error:"INVALID_DRAFT_BODY_LENGTH"
                });

                return true;
            }

            let total=0;
            const chunks=[];

            for await (const chunk of req) {

                const binary=Buffer.from(chunk);

                total+=binary.length;

                if (total>limit) {

                    respond(res,413,{
                        success:false,
                        error:"DRAFT_BODY_TOO_LARGE"
                    });

                    return true;
                }

                chunks.push(binary);
            }

            if (total!==Number(length)) {

                respond(res,400,{
                    success:false,
                    error:"DRAFT_BODY_LENGTH_MISMATCH"
                });

                return true;
            }

            const raw=Buffer.concat(chunks);

            if (
                await verifyGatewayRequest(req,raw)
                    !==true
            ) {

                respond(res,403,{
                    success:false,
                    error:"GATEWAY_AUTHORIZATION_DENIED"
                });

                return true;
            }

            let input;

            try {

                input=JSON.parse(raw.toString("utf8"));

            } catch {

                respond(res,400,{
                    success:false,
                    error:"INVALID_DRAFT_JSON"
                });

                return true;
            }

            if (
                !input ||
                typeof input!=="object" ||
                Array.isArray(input)
            ) {

                respond(res,400,{
                    success:false,
                    error:"INVALID_DRAFT_INPUT"
                });

                return true;
            }

            if (
                operation==="discoverDrafts" &&
                Object.keys(input).length!==0
            ) {

                respond(res,400,{
                    success:false,
                    error:"INVALID_DISCOVERY_INPUT"
                });

                return true;
            }

            if (
                operation==="recoverDraft" &&
                (
                    Object.keys(input).join(",")!=="draftId" ||
                    typeof input.draftId!=="string" ||
                    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
                        .test(input.draftId)
                )
            ) {

                respond(res,400,{
                    success:false,
                    error:"INVALID_RECOVERY_INPUT"
                });

                return true;
            }

            const authority=
                await resolveAuthorization(req);

            if (!authority) {

                respond(res,401,{
                    success:false,
                    error:"CUSTOMER_SESSION_REQUIRED"
                });

                return true;
            }

            let result;

            if (operation==="cancelDraft") {

                result=await repository.cancelDraft(
                    authority,input
                );

            } else if (operation==="savePatch") {

                result=await repository.savePatch(
                    authority,input
                );

            } else if (operation==="recoverDraft") {

                result=await repository.recoverDraft(
                    authority,input.draftId
                );

            } else if (operation==="discoverDrafts") {

                result=await repository.discoverDrafts(
                    authority
                );

            } else if (operation==="startEditDraft") {

                result=await repository.startEditDraft(
                    authority,input
                );

            } else if (operation==="recoverEditDraft") {

                result=await repository.recoverEditDraft(
                    authority,input
                );

            } else if (operation==="discoverEditDrafts") {

                result=await repository.discoverEditDrafts(
                    authority,input
                );

            } else {

                throw Error("UNKNOWN_CUSTOMER_DRAFT_OPERATION");
            }

            if (result?.success===true) {

                respond(res,200,result);

            } else if (
                result?.status==="DRAFT_ALREADY_COMMITTED" ||
                result?.status==="REVISION_CONFLICT" ||
                result?.status==="EDIT_DRAFT_EXPIRED"
            ) {

                respond(res,409,result);

            } else if (
                result?.status==="DRAFT_NOT_FOUND" ||
                result?.status==="EDIT_DRAFT_NOT_FOUND"
            ) {

                respond(res,404,result);

            } else {

                throw Error("DRAFT_RESULT_UNCONFIRMED");
            }

            return true;

        } catch {

            if (!res.headersSent) {

                respond(res,503,{

                    success:false,

                    status:"RECONCILIATION_REQUIRED",

                    error:"CUSTOMER_DRAFT_NOT_CONFIRMED"

                });
            }

            return true;
        }
    }

    return Object.freeze({handle});
}

module.exports=Object.freeze({

    createCustomerDraftHttp

});