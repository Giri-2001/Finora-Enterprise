"use strict";

// PAISARULE D521 - TASK H
// Node HTTP transport for signed Loan Draft requests.
// No direct repository access and no caller tenant scope.

const ROUTES=new Set([
    "/owner/storage/collections/save",
    "/owner/storage/collections/list",
    "/owner/storage/collections/recover",
    "/owner/storage/collections/quote",

    "/owner/storage/loans/draft/create",
    "/owner/storage/loans/draft/save",
    "/owner/storage/loans/draft/get",
    "/owner/storage/loans/draft/list", "/owner/storage/loans/draft/rejected", "/owner/storage/loans/draft/commit", "/owner/storage/loans/draft/recover", "/owner/storage/loans/draft/history", "/owner/storage/loans/draft/details", "/owner/storage/loans/draft/portfolio", "/owner/storage/loans/draft/confirmations", "/owner/storage/loans/draft/document-upload", "/owner/storage/loans/draft/document-download", "/owner/storage/loans/draft/document-recovery", "/owner/storage/loans/draft/document-preview", "/owner/storage/loans/draft/document-remove", "/owner/storage/loans/draft/reject"
]);

const MAX_BODY_BYTES=2101248;
const MAX_RESPONSE_BYTES=2162688;

const MAX_DOCUMENT_DOWNLOAD_RESPONSE_BYTES=11206656;

function singleton(req,name){

    const raw=req.rawHeaders;

    if(!Array.isArray(raw) ||
       raw.length%2!==0){

        return null;
    }

    let count=0;

    for(let i=0;i<raw.length;i+=2){

        if(raw[i].toLowerCase()===name){

            count++;
        }
    }

    const value=req.headers[name];

    return count===1 &&
        typeof value==="string"
            ?value:null;
}

function reply(res,status,data,responseLimit=MAX_RESPONSE_BYTES){

    if(res.destroyed || res.writableEnded){

        return;
    }

    const body=JSON.stringify(data);

    if(Buffer.byteLength(body)>responseLimit){

        return reply(res,503,{

            success:false,

            error:"RECONCILIATION_REQUIRED",

            recoveryRequired:true,

            automaticRetry:false
        });
    }

    res.writeHead(status,{

        "Content-Type":
            "application/json; charset=utf-8",

        "Content-Length":
            Buffer.byteLength(body),

        "Cache-Control":"no-store",

        "X-Content-Type-Options":"nosniff",

        "X-Frame-Options":"DENY"
    });

    res.end(body);
}

function deny(res,status,error){

    return reply(res,status,{

        success:false,
        error
    });
}

function closeDenied(req,res,status,error){

    res.setHeader("Connection","close");

    deny(res,status,error);

    req.resume();

    return true;
}

function readBody(req,limit,expected){

    return new Promise((resolve,reject)=>{

        const chunks=[];

        let total=0;
        let settled=false;

        const timer=setTimeout(()=>{

            fail("REQUEST_BODY_TIMEOUT");

        },8000);

        function cleanup(){

            clearTimeout(timer);

            req.removeListener("data",onData);
            req.removeListener("end",onEnd);
            req.removeListener("aborted",onAbort);
            req.removeListener("error",onError);
            req.removeListener("close",onClose);
        }

        function fail(code){

            if(settled)return;

            settled=true;

            req.pause();

            cleanup();

            const error=Error(code);

            error.code=code;

            reject(error);
        }

        function onData(chunk){

            total+=chunk.length;

            if(total>limit || total>expected){

                fail("REQUEST_BODY_LIMIT");

                return;
            }

            chunks.push(Buffer.from(chunk));
        }

        function onEnd(){

            if(total!==expected || total<1){

                fail("REQUEST_BODY_LENGTH");

                return;
            }

            if(settled)return;

            settled=true;

            cleanup();

            resolve(Buffer.concat(chunks,total));
        }

        function onAbort(){

            fail("REQUEST_ABORTED");
        }

        function onError(){

            fail("REQUEST_STREAM_ERROR");
        }

        function onClose(){

            fail("REQUEST_CLOSED");
        }

        req.on("data",onData);
        req.once("end",onEnd);
        req.once("aborted",onAbort);
        req.once("error",onError);
        req.once("close",onClose);

        if(req.destroyed || req.aborted){

            onAbort();
        }
    });
}

function createLoanDraftNodeHttp({

    handleSignedRequest=null,

    isReleased=()=>false

}={}){

    if(typeof isReleased!=="function" ||
       (handleSignedRequest!==null &&
        typeof handleSignedRequest!=="function")){

        throw Error("INVALID_LOAN_HTTP_DEPENDENCIES");
    }

    return async function handle(req,res){

        const rawUrl=String(req.url||"");

        const route=rawUrl.split("?")[0];

        if(!ROUTES.has(route)){

            return false;
        }

        let dispatched=false;

        try{

            // Missing production binding is always denied.

            if(
                typeof handleSignedRequest!=="function" ||
                await isReleased()!==true
            ){

                return closeDenied(

                    req,res,503,

                    "LOAN_CLOUD_NOT_RELEASED"
                );
            }

            if(rawUrl!==route){

                return closeDenied(

                    req,res,400,

                    "INVALID_LOAN_REQUEST"
                );
            }

            if(req.method!=="POST"){

                res.setHeader("Allow","POST");

                return closeDenied(

                    req,res,405,

                    "METHOD_NOT_ALLOWED"
                );
            }

            const host=singleton(req,"host");

            const origin=singleton(req,"origin");

            const contentType=singleton(
                req,"content-type"
            );

            const authorization=singleton(
                req,"authorization"
            );

            const ip=singleton(
                req,"x-paisarule-loan-ip"
            );

            const timestamp=singleton(
                req,"x-paisarule-loan-timestamp"
            );

            const nonce=singleton(
                req,"x-paisarule-loan-nonce"
            );

            const signature=singleton(
                req,"x-paisarule-loan-signature"
            );

            if(

                host!=="api.paisarule.com" ||

                origin!=="https://paisarule.com" ||

                contentType!=="application/json" ||

                !/^Bearer [a-f0-9]{64}$/.test(
                    authorization||""
                ) ||

                !ip ||

                require("node:net").isIP(ip)===0 ||

                !/^[0-9]{10}$/.test(timestamp||"") ||

                !/^[a-f0-9]{32}$/.test(nonce||"") ||

                !/^[a-f0-9]{64}$/.test(signature||"") ||

                req.headers.cookie!==undefined ||

                req.headers["content-encoding"]!==undefined ||

                req.headers["transfer-encoding"]!==undefined

            ){

                return closeDenied(

                    req,res,403,

                    "LOAN_SIGNED_REQUEST_DENIED"
                );
            }

            const length=singleton(
                req,"content-length"
            );

            const limit=route.startsWith("/owner/storage/collections/")?32768:
                route.endsWith("/get") ||
                route.endsWith("/list") || route.endsWith("/rejected") || route.endsWith("/commit") || route.endsWith("/recover") || route.endsWith("/history") || route.endsWith("/details") || route.endsWith("/portfolio") || route.endsWith("/confirmations") || route.endsWith("/document-download") || route.endsWith("/document-recovery") || route.endsWith("/document-preview") || route.endsWith("/document-remove")
                    ?1024:(route==="/owner/storage/loans/draft/reject"?8192:(route==="/owner/storage/loans/draft/document-upload"?11206656:MAX_BODY_BYTES));

            if(
                !/^[0-9]+$/.test(length||"") ||
                !Number.isSafeInteger(Number(length)) ||
                Number(length)<1 ||
                Number(length)>limit
            ){

                return closeDenied(

                    req,res,413,

                    "INVALID_BODY_SIZE"
                );
            }

            const body=await readBody(

                req,

                limit,

                Number(length)
            );

            if(await isReleased()!==true){

                deny(

                    res,503,

                    "LOAN_CLOUD_NOT_RELEASED"
                );

                return true;
            }

            dispatched=true;

            const result=await handleSignedRequest({

                method:req.method,

                path:route,

                host,

                origin,

                contentType,

                authorization,

                ip,

                timestamp,

                nonce,

                body

            },signature);

            const statuses=new Set([

                200,201,400,401,403,
                404,409,413,503
            ]);

            if(

                !result ||

                !statuses.has(result.status) ||

                !result.body ||

                typeof result.body.success!=="boolean" ||

                (
                    result.status===200 ||
                    result.status===201
                )!==result.body.success

            ){

                throw Error("INVALID_LOAN_HANDLER_RESPONSE");
            }

            // PAISARULE T88 - Download response budget.
            // Only a successful private original download
            // receives the larger response limit.

            const responseLimit=
                (route==="/owner/storage/loans/draft/document-download" ||
                 route==="/owner/storage/loans/draft/document-preview") &&
                result.status===200 &&
                result.body.success===true

                    ?MAX_DOCUMENT_DOWNLOAD_RESPONSE_BYTES
                    :MAX_RESPONSE_BYTES;

            reply(

                res,

                result.status,

                result.body,

                responseLimit
            );

            return true;

        }catch(error){

            if(res.headersSent){

                res.destroy();

                return true;
            }

            if(error?.code==="REQUEST_BODY_LIMIT"){

                return closeDenied(

                    req,res,413,

                    "INVALID_BODY_SIZE"
                );
            }

            if(dispatched){

                reply(res,503,{

                    success:false,

                    error:"RECONCILIATION_REQUIRED",

                    recoveryRequired:true,

                    automaticRetry:false
                });

            }else{

                return closeDenied(

                    req,res,503,

                    "LOAN_HTTP_UNAVAILABLE"
                );
            }

            return true;
        }
    };
}

module.exports=Object.freeze({

    createLoanDraftNodeHttp
});