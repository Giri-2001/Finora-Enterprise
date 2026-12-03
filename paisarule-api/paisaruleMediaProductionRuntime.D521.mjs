import {webcrypto} from "node:crypto";

import productionRuntime
    from "./ownerProductionReviewRuntime.D521.js";

import nonceRepository
    from "./ownerAuthNonceRepository.D521.js";

import nonceAdapter
    from "./paisaruleInternalMediaNonce.D521.js";

import {
    createCustomerMediaRuntime
} from "./paisaruleCustomerMediaRuntime.D521.mjs";

import {
    createMediaNodeHttp
} from "./paisaruleMediaNodeHttp.D521.mjs";

import {
    createInternalMediaHttps
} from "./paisaruleInternalMediaHttps.D521.mjs";

import {
    createStorageAuthorityCallback
} from "./paisaruleStorageAuthorityCallback.D521.mjs";

import {Readable} from "node:stream";

const MEDIA_PREFIX="/owner/storage/customers/media/";

const CALLBACK_ROUTES=new Set([

    "/internal/storage-authority/nonce",

    "/internal/storage-authority/authority"

]);

function deny(res,status,error) {

    res.writeHead(status,{

        "Content-Type":"application/json",

        "Cache-Control":"no-store, private",

        "X-Content-Type-Options":"nosniff"

    });

    res.end(JSON.stringify({error}));

    return true;
}

export function createMediaProductionRuntime({

    pool,

    lockPool,

    env=process.env,

    fetchImpl=fetch

}={}) {

    const approved=

        env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED==="1" &&

        env.PAISARULE_CUSTOMER_MEDIA_RELEASE_APPROVED==="1" &&

        env.PAISARULE_INTERNAL_STORAGE_RELEASE_APPROVED==="1";

    if(!approved) {

        return Object.freeze({

            enabled:false,

            async handle(req,res) {

                const route=String(req.url || "")
                    .split("?")[0];

                if(

                    route.startsWith(MEDIA_PREFIX) ||

                    CALLBACK_ROUTES.has(route)

                ) {

                    return deny(

                        res,403,"MEDIA_RELEASE_DISABLED"

                    );
                }

                return false;
            }

        });
    }

    if(

        env.RAILWAY_PROJECT_ID!==
            "f8882895-93dd-41c1-abda-e3a72b66ec75" ||

        env.RAILWAY_ENVIRONMENT_ID!==
            "f321e654-92cc-437a-9781-241e4a994b45" ||

        env.RAILWAY_SERVICE_ID!==
            "02f67f89-0d21-42aa-a24f-c54495ba32b2"

    ) {

        throw Error("MEDIA_PRODUCTION_IDENTITY_DENIED");
    }

    if(

        !pool ||

        !lockPool ||

        pool===lockPool

    ) {

        throw Error("SEPARATE_MEDIA_LOCK_POOL_REQUIRED");
    }

    const mediaSecret=

        env.PAISARULE_CUSTOMER_MEDIA_GATEWAY_SECRET;

    const storageSecret=

        env.PAISARULE_INTERNAL_MEDIA_SECRET;

    const receiptSecret=

        env.PAISARULE_MEDIA_RECEIPT_SECRET;

    const callbackSecret=

        env.PAISARULE_STORAGE_CALLBACK_SECRET;

    const secrets=[

        mediaSecret,

        storageSecret,

        receiptSecret,

        callbackSecret

    ];

    if(

        secrets.some(value=>

            !/^[a-f0-9]{64}$/.test(value || "")

        ) ||

        new Set(secrets).size!==4

    ) {

        throw Error("INDEPENDENT_MEDIA_SECRETS_REQUIRED");
    }

    const storageOrigin=

        env.PAISARULE_INTERNAL_STORAGE_ORIGIN;

    const storageUrl=new URL(storageOrigin);

    if(

        storageUrl.protocol!=="https:" ||

        storageUrl.hostname!=="paisarule.com" ||

        storageUrl.port ||

        storageUrl.pathname!=="/" ||

        storageUrl.username ||

        storageUrl.password ||

        storageUrl.search ||

        storageUrl.hash

    ) {

        throw Error("STORAGE_ORIGIN_DENIED");
    }

    const assertDatabaseIdentity=

        productionRuntime.assertDatabaseIdentity;

    const nonceAdmission=

        nonceRepository.createOwnerAuthNonceRepository({

            pool,

            assertDatabaseIdentity

        });

    const storageNonce=

        nonceAdapter.createInternalMediaNonceAdmission({

            secretHex:storageSecret,

            nonceAdmission

        });

    const sendSignedRequest=

        createInternalMediaHttps({

            origin:storageOrigin,

            fetchImpl

        });

    const runtime=createCustomerMediaRuntime({

        pool,

        lockPool,

        assertDatabaseIdentity,

        nonceAdmission,

        storageSecretHex:storageSecret,

        sendSignedRequest,

        secretHex:mediaSecret,

        receiptSecretHex:receiptSecret,

        env

    });

    const mediaHttp=createMediaNodeHttp({runtime});

    const callback=createStorageAuthorityCallback({

        releaseApproved:true,

        secretHex:callbackSecret,

        cryptoProvider:webcrypto,

        admitNonce:storageNonce,

        authorizeRemoteProof:

            runtime.authorizeRemoteProof

    });

    async function handle(req,res) {

        const raw=String(req.url || "");

        const route=raw.split("?")[0];

        if(!CALLBACK_ROUTES.has(route)) {

            return mediaHttp(req,res);
        }

        if(raw!==route || req.method!=="POST") {

            return deny(

                res,400,"INVALID_CALLBACK_REQUEST"

            );
        }

        const headers=new Headers();

        const seen=new Set();

        for(let i=0;i<req.rawHeaders.length;i+=2) {

            const name=req.rawHeaders[i].toLowerCase();

            if(seen.has(name)) {

                return deny(

                    res,400,"DUPLICATE_CALLBACK_HEADER"

                );
            }

            seen.add(name);

            headers.append(

                name,req.rawHeaders[i+1]

            );
        }

        const length=headers.get("content-length");

        if(

            !/^[0-9]+$/.test(length || "") ||

            Number(length)<1 ||

            Number(length)>4096 ||

            headers.has("transfer-encoding") ||

            headers.has("content-encoding") ||

            headers.has("cookie") ||

            headers.has("origin")

        ) {

            return deny(

                res,400,"INVALID_CALLBACK_HEADERS"

            );
        }

        const abort=new AbortController();

        const cancel=()=>abort.abort();

        const timer=setTimeout(cancel,10000);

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

            const response=

                await callback.handle(request);

            const body=Buffer.from(

                await response.arrayBuffer()

            );

            res.writeHead(response.status,{

                "Content-Type":"application/json",

                "Cache-Control":"no-store, private",

                "Content-Length":body.length

            });

            res.end(body);

            return true;

        } catch {

            if(!res.headersSent) {

                return deny(

                    res,503,"CALLBACK_UNAVAILABLE"

                );
            }

            res.destroy();

            return true;

        } finally {

            clearTimeout(timer);

            req.removeListener("aborted",cancel);
        }
    }

    return Object.freeze({

        enabled:true,

        handle,

        activeCount:runtime.activeCount

    });
}