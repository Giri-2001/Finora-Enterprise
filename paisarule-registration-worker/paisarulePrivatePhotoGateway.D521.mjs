import {

    createPrivateCustomerPhoto

} from "./paisarulePrivateCustomerPhoto.D521.mjs";

import {

    ROUTE,

    readBounded,

    createPhotoReadProtocol

} from "./paisarulePhotoReadProtocol.D521.mjs";

const PREFIX="/owner/storage/customers/media/original/";

function deny(status) {

    return new Response('{"error":"PRIVATE_PHOTO_UNAVAILABLE"}',{

        status,

        headers:{

            "Content-Type":"application/json",

            "Cache-Control":"no-store, private",

            "X-Content-Type-Options":"nosniff"

        }

    });
}

export function createPrivatePhotoGateway({

    existingFetch,

    fetchUpstream=(input,init)=>globalThis.fetch(input,init),

    cryptoProvider=globalThis.crypto

}={}) {

    return async function handle(request,env,ctx) {

        const url=new URL(request.url);

        if(!url.pathname.startsWith(PREFIX)) {

            return existingFetch(request,env,ctx);
        }

        if(

            env.PAISARULE_PRIVATE_PHOTO_READ_RELEASE_APPROVED

                !=="1"

        ) {

            return deny(403);
        }

        try {

            const protocol=createPhotoReadProtocol({

                secretHex:

                    env.PAISARULE_PRIVATE_PHOTO_READ_SECRET,

                cryptoProvider

            });

            const photo=createPrivateCustomerPhoto({

                releaseApproved:true,

                cryptoProvider,

                bucket:env.PAISARULE_CUSTOMER_MEDIA,

                async readSession({token}) {

                    const response=await existingFetch(

                        new Request(

                            "https://paisarule.com/owner/auth/session",

                            {

                                headers:{

                                    Cookie:

                                        "__Host-paisarule_owner="+token,

                                    "X-Paisarule-Browser-Session":"1",

                                    Accept:"application/json"

                                }

                            }

                        ),

                        env,ctx

                    );

                    if(response.status!==200) {

                        return null;
                    }

                    return JSON.parse(

                        new TextDecoder().decode(

                            await readBounded(

                                response.body,8192

                            )

                        )

                    );
                },

                async authorizeMediaRead({

                    authorization,

                    binding,

                    scope,

                    mediaId

                }) {

                    const signed=await protocol.sign(

                        authorization,

                        {binding,scope,mediaId}

                    );

                    const response=await fetchUpstream(

                        "https://api.paisarule.com"+ROUTE,

                        {

                            method:"POST",

                            headers:signed.headers,

                            body:signed.body,

                            redirect:"manual",

                            credentials:"omit",

                            cache:"no-store",

                            signal:AbortSignal.timeout(10000)

                        }

                    );

                    if(response.status!==200) {

                        return null;
                    }

                    return JSON.parse(

                        new TextDecoder().decode(

                            await readBounded(

                                response.body,4096

                            )

                        )

                    );
                }

            });

            return await photo(request);

        } catch {

            return deny(503);
        }
    };
}