import {
    createCustomerMediaGateway
} from "./paisaruleCustomerMediaGateway.D521.mjs";

import {
    createInternalMediaReceiver
} from "./paisaruleInternalMediaReceiver.D521.mjs";

import {
    createRemoteStorageAuthority
} from "./paisaruleStorageAuthorityCallback.D521.mjs";

const MEDIA="/owner/storage/customers/media/";

const INTERNAL="/internal/customer-media/";

const MEDIA_ROUTES=new Set([

    MEDIA+"start",

    MEDIA+"status",

    MEDIA+"part",

    MEDIA+"finish",

    MEDIA+"replace"

]);

const STORAGE_ROUTES=new Set([

    INTERNAL+"start",

    INTERNAL+"part",

    INTERNAL+"finish"

]);

function json(status,error) {

    return new Response(JSON.stringify({error}),{

        status,

        headers:{

            "Content-Type":"application/json",

            "Cache-Control":"no-store, private",

            "X-Content-Type-Options":"nosniff",

            "Referrer-Policy":"no-referrer"

        }
    });
}

export function isMediaRuntimeRoute(path) {

    return path.startsWith(MEDIA) ||

        path.startsWith(INTERNAL);
}

export function createMediaGatewayRuntime({

    existingFetch,

    fetchUpstream=(input,init)=>globalThis.fetch(input,init),

    cryptoProvider=globalThis.crypto,

    createDigestStream

}={}) {

    if(typeof existingFetch!=="function") {

        throw Error("EXISTING_GATEWAY_REQUIRED");
    }

    return async function handle(request,env,ctx) {

        const url=new URL(request.url);

        if(!isMediaRuntimeRoute(url.pathname)) {

            return existingFetch(request,env,ctx);
        }

        if(url.origin!=="https://paisarule.com") {

            return json(403,"MEDIA_ORIGIN_DENIED");
        }

        const enabled=

            env.PAISARULE_CUSTOMER_WRITE_GATEWAY_ENABLED==="1" &&

            env.PAISARULE_CUSTOMER_MEDIA_GATEWAY_ENABLED==="1" &&

            env.PAISARULE_INTERNAL_STORAGE_RELEASE_APPROVED==="1";

        if(!enabled) {

            return json(403,"MEDIA_RELEASE_DISABLED");
        }

        if(

            !MEDIA_ROUTES.has(url.pathname) &&

            !STORAGE_ROUTES.has(url.pathname)

        ) {

            return json(404,"MEDIA_ROUTE_NOT_FOUND");
        }

        if(url.search) {

            return json(400,"MEDIA_QUERY_DENIED");
        }

        try {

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

                return json(

                    503,"MEDIA_CONFIGURATION_UNAVAILABLE"

                );
            }

            if(STORAGE_ROUTES.has(url.pathname)) {

                const bucket=env.PAISARULE_CUSTOMER_MEDIA;

                if(!bucket) {

                    return json(

                        503,"PRIVATE_MEDIA_BUCKET_REQUIRED"

                    );
                }

                const remoteAuthority=

                    createRemoteStorageAuthority({

                        origin:"https://api.paisarule.com",

                        secretHex:callbackSecret,

                        cryptoProvider,

                        fetchImpl:fetchUpstream

                    });

                const receiver=

                    createInternalMediaReceiver({

                        releaseApproved:true,

                        bucket,

                        secretHex:storageSecret,

                        receiptSecretHex:receiptSecret,

                        cryptoProvider,

                        ...(createDigestStream ?

                            {createDigestStream}:{}),

                        admitNonce:

                            remoteAuthority.admitNonce,

                        assertRemoteOperation:

                            remoteAuthority.assertRemoteOperation

                    });

                return receiver.handle(request);
            }

            const gateway=createCustomerMediaGateway({

                releaseApproved:true,

                secretHex:mediaSecret,

                cryptoProvider,

                maxPartBytes:5242880,

                fetchUpstream,

                async verifyBrowserSession({

                    authorization,

                    binding

                }) {

                    if(

                        !/^Bearer [a-f0-9]{64}$/

                            .test(authorization || "") ||

                        !/^[a-f0-9]{64}$/

                            .test(binding || "")

                    ) {

                        return false;
                    }

                    const token=authorization.slice(7);

                    const sessionRequest=new Request(

                        "https://paisarule.com/owner/auth/session",

                        {

                            method:"GET",

                            headers:{

                                "Cookie":

                                    "__Host-paisarule_owner="+token,

                                "X-Paisarule-Browser-Session":

                                    "1",

                                "Accept":"application/json"

                            },

                            redirect:"manual",

                            cache:"no-store"

                        }

                    );

                    const session=await existingFetch(

                        sessionRequest,env,ctx

                    );

                    if(session.status!==200) {

                        return false;
                    }

                    // Never infer authorization solely
                    // from HTTP 200. Require the exact
                    // verified existing session contract.

                    const result=

                        await session.json();

                    const record=result;

                    const validUuid=value=>

                        typeof value==="string" &&

                        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

                    return (

                        record?.success===true &&

                        record.status==="OWNER_SESSION_VALID" &&

                        record.role==="OWNER" &&

                        record.binding===binding &&

                        validUuid(record.ownerId) &&

                        validUuid(record.businessId) &&

                        validUuid(record.branchId) &&

                        typeof record.databaseNow==="string" &&

                        typeof record.expiresAt==="string" &&

                        Number.isFinite(

                            Date.parse(record.databaseNow)

                        ) &&

                        Number.isFinite(

                            Date.parse(record.expiresAt)

                        ) &&

                        Date.parse(record.expiresAt)>

                            Date.parse(record.databaseNow)

                    );
                }

            });

            return gateway.handle(request);

        } catch {

            return json(

                503,"MEDIA_RUNTIME_UNAVAILABLE"

            );
        }
    };
}