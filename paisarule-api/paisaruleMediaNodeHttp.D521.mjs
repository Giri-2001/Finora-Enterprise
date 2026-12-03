import { Readable } from "node:stream";

const PREFIX="/owner/storage/customers/media/";

const ROUTES=new Set([
    PREFIX+"start",
    PREFIX+"status",
    PREFIX+"part",
    PREFIX+"finish",
    PREFIX+"replace"
]);

export function createMediaNodeHttp({runtime}) {

    if(typeof runtime?.handle!=="function") {

        throw Error("MEDIA_RUNTIME_REQUIRED");
    }

    return async function handle(req,res) {

        const route=String(req.url || "");

        if(!ROUTES.has(route.split("?")[0])) {

            return false;
        }

        function reply(status,error) {

            res.writeHead(status,{

                "Content-Type":"application/json",

                "Cache-Control":"no-store",

                "X-Content-Type-Options":"nosniff"

            });

            res.end(JSON.stringify({error}));

            return true;
        }

        if(route.includes("?")) {

            return reply(400,"INVALID_MEDIA_ROUTE");
        }

        if(runtime.enabled!==true) {

            return reply(403,"MEDIA_RELEASE_DISABLED");
        }

        if(req.method!=="POST") {

            return reply(405,"METHOD_NOT_ALLOWED");
        }

        const headers=new Headers();

        const seen=new Set();

        for(let i=0;i<req.rawHeaders.length;i+=2) {

            const name=req.rawHeaders[i].toLowerCase();

            const value=req.rawHeaders[i+1];

            const protectedHeader=

                name==="authorization" ||

                name==="content-length" ||

                name==="content-type" ||

                name.startsWith("x-paisarule-");

            if(protectedHeader && seen.has(name)) {

                return reply(400,"DUPLICATE_MEDIA_HEADER");
            }

            seen.add(name);

            headers.append(name,value);
        }

        if(

            headers.has("cookie") ||

            headers.has("transfer-encoding") ||

            headers.has("content-encoding")

        ) {

            return reply(400,"INVALID_MEDIA_HEADERS");
        }

        const size=headers.get("content-length");

        const max=route===PREFIX+"part" ? 5242880 : 4096;

        if(

            size===null ||

            !/^[0-9]+$/.test(size) ||

            Number(size)<1 ||

            Number(size)>max

        ) {

            return reply(413,"INVALID_MEDIA_BODY_LENGTH");
        }

        const abort=new AbortController();

        const timeout=setTimeout(()=>abort.abort(),25000);

        const cancel=()=>abort.abort();

        req.once("aborted",cancel);

        try {

            const request=new Request(

                "https://api.paisarule.com"+route,

                {

                    method:"POST",

                    headers,

                    body:Readable.toWeb(req),

                    duplex:"half",

                    signal:abort.signal

                }

            );

            const response=await runtime.handle(request);

            const body=Buffer.from(

                await response.arrayBuffer()

            );

            if(body.length>262144) {

                return reply(
                    503,"MEDIA_RESPONSE_TOO_LARGE"
                );
            }

            res.writeHead(response.status,{

                "Content-Type":"application/json",

                "Content-Length":body.length,

                "Cache-Control":"no-store, private",

                "X-Content-Type-Options":"nosniff"

            });

            res.end(body);

            return true;

        } catch {

            if(!res.headersSent) {

                return reply(

                    503,

                    "MEDIA_RECONCILIATION_REQUIRED"

                );
            }

            res.destroy();

            return true;

        } finally {

            clearTimeout(timeout);

            req.removeListener("aborted",cancel);
        }
    };
}