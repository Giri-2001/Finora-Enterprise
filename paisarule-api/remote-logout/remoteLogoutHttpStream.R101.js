"use strict";

const {

    encodeSessionEvent

}=require("./remoteLogoutStream.R100.js");

const ROUTE="/owner/auth/session/events";

function createOwnerSessionEventHttp({

    enabled=false,

    streamService,

    authenticateIngress

}={}){

    if(
        enabled===true &&
        (
            typeof streamService?.open!=="function" ||
            typeof authenticateIngress!=="function"
        )
    ){
        throw Error(
            "HTTP_STREAM_DEPENDENCIES_REQUIRED"
        );
    }

    function secureHeaders(res){

        res.setHeader(
            "Cache-Control",
            "no-store, no-cache, no-transform"
        );

        res.setHeader(
            "Pragma",
            "no-cache"
        );

        res.setHeader(
            "X-Content-Type-Options",
            "nosniff"
        );

        res.setHeader(
            "Referrer-Policy",
            "no-referrer"
        );
    }

    function deny(res,status,error){

        if(res.destroyed || res.writableEnded){
            return true;
        }

        if(res.headersSent){

            res.end();

            return true;
        }

        secureHeaders(res);

        res.statusCode=status;

        res.setHeader(
            "Content-Type",
            "application/json; charset=utf-8"
        );

        res.end(JSON.stringify({

            success:false,

            status:error
        }));

        return true;
    }

    function readHeaders(req){

        const raw=req.rawHeaders;

        if(
            !Array.isArray(raw) ||
            raw.length%2!==0 ||
            raw.length>200
        ){
            return null;
        }

        const headers=new Map();

        for(let i=0;i<raw.length;i+=2){

            const name=raw[i].toLowerCase();

            const value=raw[i+1];

            if(
                headers.has(name) ||
                /[\r\n\u0000]/.test(value)
            ){
                return null;
            }

            headers.set(name,value);
        }

        return headers;
    }

    async function handle(req,res){

        const url=String(req?.url || "");

        if(url.split("?")[0]!==ROUTE){

            return false;
        }

        if(enabled!==true){

            return deny(
                res,404,"NOT_FOUND"
            );
        }

        if(req.method!=="GET" || url!==ROUTE){

            return deny(
                res,400,"INVALID_REQUEST"
            );
        }

        const headers=readHeaders(req);

        if(
            !headers ||
            headers.has("cookie") ||
            headers.has("transfer-encoding") ||
            headers.has("content-encoding") ||
            (
                headers.has("content-length") &&
                headers.get("content-length")!=="0"
            )
        ){

            return deny(
                res,400,"INVALID_REQUEST"
            );
        }

        const tokenMatch=

            /^Bearer ([a-f0-9]{64})$/

                .exec(
                    headers.get("authorization") || ""
                );

        if(!tokenMatch){

            return deny(
                res,401,"SESSION_REQUIRED"
            );
        }

        if(
            headers.get("accept")!=="text/event-stream"
        ){

            return deny(
                res,406,"EVENT_STREAM_REQUIRED"
            );
        }

        const controller=new AbortController();

        const abort=()=>controller.abort();

        res.once("close",abort);

        req.once("aborted",abort);

        function cleanup(){

            res.removeListener("close",abort);

            req.removeListener("aborted",abort);
        }

        let started=false;

        let serviceClose=null;

        const onAbort=()=>{

            serviceClose?.();

            cleanup();
        };

        controller.signal.addEventListener(
            "abort",
            onAbort,
            {once:true}
        );

        try{

            // Must verify the actual signed gateway.
            // Header values alone are not proof of trust.

            const ingress=

                await authenticateIngress(req,headers);

            if(
                ingress?.verified!==true ||
                controller.signal.aborted ||
                res.destroyed
            ){

                cleanup();

                return deny(
                    res,403,"REQUEST_NOT_AUTHORIZED"
                );
            }

            const sink={

                send(event){

                    if(
                        controller.signal.aborted ||
                        res.destroyed ||
                        res.writableEnded
                    ){

                        return false;
                    }

                    if(!started){

                        if(
                            event.type!==
                            "SESSION_STREAM_READY"
                        ){

                            return false;
                        }

                        secureHeaders(res);

                        res.statusCode=200;

                        res.setHeader(
                            "Content-Type",
                            "text/event-stream; charset=utf-8"
                        );

                        res.setHeader(
                            "X-Accel-Buffering",
                            "no"
                        );

                        started=true;
                    }

                    return res.write(
                        encodeSessionEvent(event)
                    );
                },

                close(){

                    // Before READY, allow the HTTP handler
                    // to return the correct denial status.

                    if(started){

                        if(
                            !res.destroyed &&
                            !res.writableEnded
                        ){

                            res.end();
                        }

                        cleanup();
                    }
                }
            };

            const result=await streamService.open({

                sessionToken:tokenMatch[1],

                context:{

                    trustedIngress:true,

                    signal:controller.signal
                },

                sink
            });

            if(!result.success){

                cleanup();

                const status=

                    result.status==="OWNER_SESSION_INVALID"

                        ? 401

                        : 503;

                return deny(
                    res,status,result.status
                );
            }

            serviceClose=result.close;

            if(
                controller.signal.aborted ||
                res.destroyed ||
                res.writableEnded
            ){

                serviceClose?.();

                cleanup();
            }

            return true;

        }catch{

            serviceClose?.();

            cleanup();

            return deny(
                res,503,"SESSION_STREAM_UNAVAILABLE"
            );
        }
    }

    return Object.freeze({

        handle
    });
}

module.exports=Object.freeze({

    ROUTE,

    createOwnerSessionEventHttp
});