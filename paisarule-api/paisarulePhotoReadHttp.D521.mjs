import {webcrypto} from "node:crypto";

import {Readable} from "node:stream";

import {

    ROUTE,

    validInput,

    readBounded,

    createPhotoReadProtocol

} from "./paisarulePhotoReadProtocol.D521.mjs";

import authorityModule

    from "./paisarulePhotoReadAuthority.D521.js";

import nonceModule

    from "./ownerAuthNonceRepository.D521.js";

function json(status,data) {

    return new Response(JSON.stringify(data),{

        status,

        headers:{

            "Content-Type":"application/json",

            "Cache-Control":"no-store, private",

            "X-Content-Type-Options":"nosniff"

        }

    });
}

export function createPhotoReadHttp({

    releaseApproved=false,

    secretHex,

    nonceAdmission,

    authorizeMediaRead,

    cryptoProvider=webcrypto,

    now=Date.now

}={}) {

    if(releaseApproved!==true) {

        return async()=>json(403,{

            allowed:false

        });
    }

    if(

        typeof nonceAdmission?.admit!=="function" ||

        typeof authorizeMediaRead!=="function"

    ) {

        throw Error("PHOTO_HTTP_BINDINGS_REQUIRED");
    }

    const protocol=createPhotoReadProtocol({

        secretHex,

        cryptoProvider,

        now

    });

    return async function handle(request) {

        try {

            const url=new URL(request.url);

            if(

                url.origin!=="https://api.paisarule.com" ||

                url.pathname!==ROUTE ||

                url.search ||

                request.method!=="POST"

            ) {

                return json(404,{allowed:false});
            }

            const h=request.headers;

            if(

                h.has("cookie") ||

                h.has("origin") ||

                h.has("content-encoding") ||

                h.get("content-type")!==

                    "application/json"

            ) {

                return json(403,{allowed:false});
            }

            const proof={

                authorization:h.get("authorization"),

                timestamp:h.get("x-pr-photo-time"),

                nonce:h.get("x-pr-photo-nonce"),

                body:await readBounded(request.body)

            };

            if(!await protocol.verify(

                proof,

                h.get("x-pr-photo-signature")

            )) {

                return json(403,{allowed:false});
            }

            const input=JSON.parse(

                new TextDecoder(

                    "utf-8",{fatal:true}

                ).decode(proof.body)

            );

            if(!validInput(input)) {

                return json(400,{allowed:false});
            }

            const admitted=await nonceAdmission.admit({

                nonceKey:

                    await protocol.nonceKey(proof.nonce),

                signedTimestamp:

                    Math.floor(Number(proof.timestamp)/1000),

                maxClockSkewSeconds:30,

                ttlSeconds:90

            });

            if(admitted!==true) {

                return json(403,{allowed:false});
            }

            const result=await authorizeMediaRead({

                ...input,

                authorization:proof.authorization

            });

            if(result?.allowed!==true) {

                return json(404,{allowed:false});
            }

            return json(200,result);

        } catch {

            return json(503,{allowed:false});
        }
    };
}

export function createProductionPhotoReadHttp({

    pool,

    assertDatabaseIdentity,

    env=process.env

}={}) {

    const authority=

        authorityModule.createPhotoReadAuthority({

            pool,

            assertDatabaseIdentity,

            env

        });

    const handle=authority.enabled

        ? createPhotoReadHttp({

            releaseApproved:true,

            secretHex:

                env.PAISARULE_PRIVATE_PHOTO_READ_SECRET,

            nonceAdmission:

                nonceModule.createOwnerAuthNonceRepository({

                    pool,

                    assertDatabaseIdentity

                }),

            authorizeMediaRead:

                authority.authorizeMediaRead

        })

        : createPhotoReadHttp();

    return async function nodeHandle(req,res) {

        const path=String(req.url || "").split("?")[0];

        if(path!==ROUTE) return false;

        const abort=new AbortController();

        const timer=setTimeout(()=>abort.abort(),10000);

        const cancel=()=>abort.abort();

        req.once("aborted",cancel);

        try {

            const headers=new Headers();

            const seen=new Set();

            for(let i=0;i<req.rawHeaders.length;i+=2) {

                const name=req.rawHeaders[i].toLowerCase();

                if(seen.has(name)) {

                    throw Error("DUPLICATE_HEADER");
                }

                seen.add(name);

                headers.append(

                    name,req.rawHeaders[i+1]

                );
            }

            const length=headers.get("content-length");

            if(

                req.method!=="POST" ||

                req.url!==ROUTE ||

                !/^[0-9]+$/.test(length || "") ||

                Number(length)<1 ||

                Number(length)>2048 ||

                headers.has("transfer-encoding")

            ) {

                throw Error("INVALID_PHOTO_HTTP_REQUEST");
            }

            const request=new Request(

                "https://api.paisarule.com"+ROUTE,

                {

                    method:"POST",

                    headers,

                    body:Readable.toWeb(req),

                    duplex:"half",

                    signal:abort.signal

                }
            );

            const result=await handle(request);

            const body=Buffer.from(

                await result.arrayBuffer()

            );

            res.writeHead(result.status,{

                "Content-Type":"application/json",

                "Cache-Control":"no-store, private",

                "Content-Length":body.length

            });

            res.end(body);

        } catch {

            if(!res.headersSent) {

                res.writeHead(503,{

                    "Content-Type":"application/json",

                    "Cache-Control":"no-store"

                });

                res.end('{"allowed":false}');

            } else {

                res.destroy();
            }

        } finally {

            clearTimeout(timer);

            req.removeListener("aborted",cancel);
        }

        return true;
    };
}