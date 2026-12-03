const ORIGIN="https://paisarule.com";

const PREFIX="/owner/storage/customers/media/original/";

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

function deny(status,error) {

    return new Response(JSON.stringify({error}),{

        status,

        headers:{

            "Content-Type":"application/json",

            "Cache-Control":"no-store, private",

            "X-Content-Type-Options":"nosniff",

            "Cross-Origin-Resource-Policy":"same-origin",

            "Referrer-Policy":"no-referrer"

        }
    });
}

function cookieToken(request) {

    const values=(request.headers.get("cookie") || "")

        .split(";")

        .map(value=>value.trim())

        .filter(value=>

            value.startsWith("__Host-paisarule_owner=")

        )

        .map(value=>

            value.slice("__Host-paisarule_owner=".length)

        );

    return values.length===1 && SHA.test(values[0])

        ? values[0]

        : null;
}

function validSession(session,binding) {

    return (

        session?.success===true &&

        session.status==="OWNER_SESSION_VALID" &&

        session.role==="OWNER" &&

        session.binding===binding &&

        UUID.test(session.ownerId || "") &&

        UUID.test(session.businessId || "") &&

        UUID.test(session.branchId || "") &&

        typeof session.databaseNow==="string" &&

        typeof session.expiresAt==="string" &&

        Number.isFinite(Date.parse(session.databaseNow)) &&

        Number.isFinite(Date.parse(session.expiresAt)) &&

        Date.parse(session.expiresAt)>

            Date.parse(session.databaseNow)

    );
}

async function bindingFor(token,cryptoProvider) {

    const digest=await cryptoProvider.subtle.digest(

        "SHA-256",

        new TextEncoder().encode(

            "PAISARULE_BROWSER_BINDING_V1:"+token

        )
    );

    return Array.from(

        new Uint8Array(digest),

        n=>n.toString(16).padStart(2,"0")

    ).join("");
}

function expectedKey(scope,mediaId) {

    return [

        "customers",

        scope.ownerId,

        scope.businessId,

        scope.branchId,

        mediaId,

        "original"

    ].join("/");
}

// Determine safe raster MIME type from original bytes.
// Never trust the filename or client-declared MIME type.

function imageType(bytes) {

    const match=(offset,pattern)=>

        pattern.every(

            (value,index)=>bytes[offset+index]===value

        );

    if(match(0,[255,216,255])) {

        return "image/jpeg";
    }

    if(match(0,[137,80,78,71,13,10,26,10])) {

        return "image/png";
    }

    if(

        match(0,[82,73,70,70]) &&

        match(8,[87,69,66,80])

    ) {

        return "image/webp";
    }

    if(

        match(0,[71,73,70,56,55,97]) ||

        match(0,[71,73,70,56,57,97])

    ) {

        return "image/gif";
    }

    if(

        match(4,[102,116,121,112]) &&

        (

            match(8,[97,118,105,102]) ||

            match(8,[97,118,105,115])

        )

    ) {

        return "image/avif";
    }

    return null;
}

export function createPrivateCustomerPhoto({

    releaseApproved=false,

    bucket,

    readSession,

    authorizeMediaRead,

    cryptoProvider=globalThis.crypto

}={}) {

    if(releaseApproved!==true) {

        return async()=>deny(

            403,"PRIVATE_PHOTO_RELEASE_DISABLED"

        );
    }

    if(

        typeof bucket?.head!=="function" ||

        typeof bucket?.get!=="function" ||

        typeof readSession!=="function" ||

        typeof authorizeMediaRead!=="function"

    ) {

        throw Error("PRIVATE_PHOTO_BINDINGS_REQUIRED");
    }

    return async function handle(request) {

        const url=new URL(request.url);

        if(

            url.origin!==ORIGIN ||

            !url.pathname.startsWith(PREFIX)

        ) {

            return deny(404,"NOT_FOUND");
        }

        if(request.method!=="GET") {

            return deny(405,"METHOD_NOT_ALLOWED");
        }

        const mediaId=url.pathname.slice(PREFIX.length);

        if(!UUID.test(mediaId)) {

            return deny(404,"NOT_FOUND");
        }

        // Existing html-to-image cacheBust support.
        // Accept only one numeric cache-busting parameter.

        const validCacheQuery =
            url.search === "" ||
            /^\?[0-9]{1,16}$/.test(url.search) ||
            /^\?cacheBust=[0-9]{1,16}$/.test(url.search);

        if (!validCacheQuery) {
            return deny(400,"INVALID_PHOTO_QUERY");
        }

        const site=request.headers.get("sec-fetch-site");

        if(

            (site!==null && site!=="same-origin") ||

            request.headers.has("authorization") ||

            request.headers.has("range")

        ) {

            return deny(403,"PHOTO_REQUEST_DENIED");
        }

        const origin=request.headers.get("origin");

        if(origin!==null && origin!==ORIGIN) {

            return deny(403,"PHOTO_REQUEST_DENIED");
        }

        const token=cookieToken(request);

        if(!token) {

            return deny(401,"SESSION_REQUIRED");
        }

        try {

            const binding=await bindingFor(

                token,cryptoProvider

            );

            const session=await readSession({

                token,

                binding

            });

            if(!validSession(session,binding)) {

                return deny(401,"SESSION_INVALID");
            }

            const scope=Object.freeze({

                role:"OWNER",

                ownerId:session.ownerId,

                businessId:session.businessId,

                branchId:session.branchId

            });

            // Mandatory server-authoritative lookup.
            // Must confirm an existing committed Customer
            // currently references this VERIFIED media ID.

            const media=await authorizeMediaRead({

                authorization:"Bearer "+token,

                binding,

                scope,

                mediaId

            });

            if(

                media?.allowed!==true ||

                media.customerCommitted!==true ||

                media.status!=="VERIFIED" ||

                media.mediaId!==mediaId ||

                media.ownerId!==scope.ownerId ||

                media.businessId!==scope.businessId ||

                media.branchId!==scope.branchId ||

                media.objectKey!==expectedKey(scope,mediaId) ||

                !Number.isSafeInteger(media.originalBytes) ||

                media.originalBytes<1 ||

                !SHA.test(media.sha256 || "")

            ) {

                return deny(404,"PHOTO_NOT_FOUND");
            }

            const snapshot=await bucket.head(

                media.objectKey

            );

            if(

                !snapshot ||

                snapshot.key!==media.objectKey ||

                snapshot.size!==media.originalBytes ||

                typeof snapshot.etag!=="string" ||

                !snapshot.etag ||

                typeof snapshot.version!=="string" ||

                !snapshot.version

            ) {

                return deny(404,"PHOTO_NOT_FOUND");
            }

            const probe=await bucket.get(

                media.objectKey,

                {

                    onlyIf:{

                        etagMatches:snapshot.etag

                    },

                    range:{

                        offset:0,

                        length:Math.min(

                            32,media.originalBytes

                        )

                    }

                }

            );

            if(

                !probe?.body ||

                probe.version!==snapshot.version ||

                probe.etag!==snapshot.etag

            ) {

                return deny(404,"PHOTO_NOT_FOUND");
            }

            const headerBytes=new Uint8Array(

                await probe.arrayBuffer()

            );

            const contentType=imageType(headerBytes);

            if(!contentType) {

                return deny(415,"PHOTO_FORMAT_NOT_SUPPORTED");
            }

            // Reconfirm the live session before
            // delivering original private bytes.

            const current=await readSession({

                token,

                binding

            });

            if(

                !validSession(current,binding) ||

                current.ownerId!==scope.ownerId ||

                current.businessId!==scope.businessId ||

                current.branchId!==scope.branchId

            ) {

                return deny(401,"SESSION_CHANGED");
            }

            const confirmed=await authorizeMediaRead({

                authorization:"Bearer "+token,

                binding,

                scope,

                mediaId

            });

            if(

                confirmed?.allowed!==true ||

                confirmed.customerCommitted!==true ||

                confirmed.status!=="VERIFIED" ||

                confirmed.mediaId!==mediaId ||

                confirmed.ownerId!==scope.ownerId ||

                confirmed.businessId!==scope.businessId ||

                confirmed.branchId!==scope.branchId ||

                confirmed.objectKey!==media.objectKey ||

                confirmed.originalBytes!==media.originalBytes ||

                confirmed.sha256!==media.sha256

            ) {

                return deny(404,"PHOTO_NOT_FOUND");
            }

            const original=await bucket.get(

                media.objectKey,

                {

                    onlyIf:{

                        etagMatches:snapshot.etag

                    }

                }

            );

            if(

                !original?.body ||

                original.key!==media.objectKey ||

                original.size!==media.originalBytes ||

                original.etag!==snapshot.etag ||

                original.version!==snapshot.version

            ) {

                return deny(404,"PHOTO_NOT_FOUND");
            }

            // Stream original bytes.
            // No resizing, compression or Base64 conversion.

            return new Response(original.body,{

                status:200,

                headers:{

                    "Content-Type":contentType,

                    "Content-Length":String(

                        media.originalBytes

                    ),

                    "Content-Disposition":"inline",

                    "Cache-Control":

                        "no-store, private, max-age=0",

                    "Pragma":"no-cache",

                    "Vary":"Cookie",

                    "X-Content-Type-Options":"nosniff",

                    "Cross-Origin-Resource-Policy":

                        "same-origin",

                    "Referrer-Policy":"no-referrer",

                    "Content-Security-Policy":

                        "default-src 'none'; sandbox"

                }
            });

        } catch {

            return deny(503,"PRIVATE_PHOTO_UNAVAILABLE");
        }
    };
}