import {

    createSignedMediaRequest,

    createMediaAuthenticationAdapter

} from "./paisaruleSignedMediaRequest.D521.mjs";

function extractSigned(request,route,operation) {

    const headers=request.headers;

    const timestamp=headers.get(
        "x-paisarule-signed-timestamp"
    );

    if(!/^[0-9]{1,16}$/.test(timestamp || "")) {

        return null;
    }

    let part=null;

    if(operation==="part") {

        part={

            mediaId:headers.get(
                "x-paisarule-media-id"
            ),

            draftId:headers.get(
                "x-paisarule-draft-id"
            ),

            partNumber:Number(headers.get(
                "x-paisarule-media-part-number"
            )),

            sha256:headers.get(
                "x-paisarule-part-sha256"
            )

        };
    }

    return Object.freeze({

        method:request.method,

        route,

        authorization:headers.get("authorization"),

        timestamp:Number(timestamp),

        nonce:headers.get(
            "x-paisarule-signed-nonce"
        ),

        bodySha256:headers.get(
            "x-paisarule-signed-body-sha256"
        ),

        part:part ? Object.freeze(part) : null

    });
}

export function createMediaApiAuthentication({

    secretHex,

    now=()=>Date.now(),

    cryptoProvider=globalThis.crypto,

    admitNonce,

    authenticateOwner

}) {

    const verifier=createSignedMediaRequest({

        secretHex,

        now,

        cryptoProvider

    });

    const adapter=createMediaAuthenticationAdapter({

        verifier,

        admitNonce,

        authenticateOwner

    });

    const admissions=new WeakMap();

    async function preAuthenticate({

        request,

        route,

        operation

    }) {

        const signed=extractSigned(

            request,route,operation

        );

        if(!signed) {

            return null;
        }

        const signature=request.headers.get(
            "x-paisarule-signed-signature"
        );

        if(

            await verifier.verify(

                signed,signature

            )!==true

        ) {

            return null;
        }

        const ticket=Object.freeze({});

        admissions.set(ticket,{

            request,

            route,

            operation,

            signed,

            signature

        });

        return ticket;
    }

    async function authenticateRequest({

        request,

        admission,

        operation,

        route,

        bodySha256,

        part

    }) {

        const saved=admissions.get(admission);

        if(!saved) {

            return null;
        }

        // Admission ticket may be consumed once.

        admissions.delete(admission);

        if(

            saved.request!==request ||

            saved.operation!==operation ||

            saved.route!==route ||

            saved.signed.bodySha256!==bodySha256

        ) {

            return null;
        }

        const signed=saved.signed;

        if(operation==="part") {

            if(

                !part ||

                !signed.part ||

                part.mediaId!==signed.part.mediaId ||

                part.draftId!==signed.part.draftId ||

                part.partNumber!==signed.part.partNumber ||

                part.sha256!==signed.part.sha256

            ) {

                return null;
            }

        } else if(part!==null) {

            return null;
        }

        return adapter.authenticate(

            signed,

            saved.signature

        );
    }

    return Object.freeze({

        preAuthenticate,

        authenticateRequest

    });
}