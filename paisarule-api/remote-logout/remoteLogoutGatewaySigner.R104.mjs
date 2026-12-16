const DOMAIN=
    "PAISARULE_REMOTE_LOGOUT_GATEWAY_V1";

const HOST="api.paisarule.com";

const ORIGIN="https://paisarule.com";

const SEND=
    "/owner/auth/remote-logout/send";

const VERIFY=
    "/owner/auth/remote-logout/verify";

const EVENTS=
    "/owner/auth/session/events";

const encoder=new TextEncoder();

function hex(bytes){

    return Array.from(

        new Uint8Array(bytes),

        b=>b.toString(16).padStart(2,"0")

    ).join("");
}

function validIp(ip){

    if(

        typeof ip!=="string" ||

        ip.length>45 ||

        ip!==ip.trim()

    ){

        return false;
    }

    if(ip.includes(":")){

        if(!/^[a-fA-F0-9:.]+$/.test(ip)){

            return false;
        }

        try{

            new URL("https://["+ip+"]/");

            return true;

        }catch{

            return false;
        }
    }

    const parts=ip.split(".");

    return (

        parts.length===4 &&

        parts.every(part=>

            /^(0|[1-9][0-9]{0,2})$/
                .test(part) &&

            Number(part)<=255
        )
    );
}

async function sha256(bytes){

    return hex(

        await crypto.subtle.digest(

            "SHA-256",

            bytes
        )
    );
}

// SERVER-SIDE WORKER ONLY.
// Never import into a public renderer or native app.

export async function createRemoteLogoutGatewaySigner({

    secretHex

}={}){

    if(

        typeof secretHex!=="string" ||

        !/^[a-fA-F0-9]{64}$/.test(secretHex)

    ){

        throw Error("REMOTE_GATEWAY_SECRET_REQUIRED");
    }

    const raw=Uint8Array.from(

        secretHex.match(/.{2}/g),

        part=>parseInt(part,16)
    );

    let key;

    try{

        key=await crypto.subtle.importKey(

            "raw",

            raw,

            {
                name:"HMAC",
                hash:"SHA-256"
            },

            false,

            ["sign"]
        );

    }finally{

        raw.fill(0);
    }

    async function sign({

        path,

        verifiedClientIp,

        body=new Uint8Array(),

        authorization=""

    }={}){

        if(

            ![SEND,VERIFY,EVENTS].includes(path) ||

            !validIp(verifiedClientIp) ||

            !(body instanceof Uint8Array)

        ){

            throw Error("INVALID_REMOTE_SIGNING_INPUT");
        }

        const stream=path===EVENTS;

        const method=stream?"GET":"POST";

        const contentType=

            stream?"":"application/json";

        const accept=

            stream

                ?"text/event-stream"

                :"application/json";

        if(stream){

            if(

                body.byteLength!==0 ||

                typeof authorization!=="string" ||

                !/^Bearer [a-f0-9]{64}$/
                    .test(authorization)

            ){

                throw Error("INVALID_EVENT_AUTHORIZATION");
            }

        }else{

            if(

                authorization!=="" ||

                body.byteLength<1 ||

                body.byteLength>1024

            ){

                throw Error("INVALID_REMOTE_POST_BODY");
            }
        }

        const bytes=new Uint8Array(body);

        const timestamp=String(

            Math.floor(Date.now()/1000)
        );

        if(!/^[0-9]{10}$/.test(timestamp)){

            throw Error("INVALID_WORKER_CLOCK");
        }

        const nonce=hex(

            crypto.getRandomValues(
                new Uint8Array(16)
            )
        );

        const canonical=JSON.stringify([

            DOMAIN,

            method,

            path,

            HOST,

            ORIGIN,

            contentType,

            accept,

            verifiedClientIp,

            timestamp,

            nonce,

            await sha256(bytes),

            await sha256(
                encoder.encode(authorization)
            )
        ]);

        const signature=hex(

            await crypto.subtle.sign(

                "HMAC",

                key,

                encoder.encode(canonical)
            )
        );

        const headers={

            origin:ORIGIN,

            accept,

            "x-paisarule-remote-auth-ip":
                verifiedClientIp,

            "x-paisarule-remote-auth-time":
                timestamp,

            "x-paisarule-remote-auth-nonce":
                nonce,

            "x-paisarule-remote-auth-signature":
                signature
        };

        if(stream){

            headers.authorization=authorization;

        }else{

            headers["content-type"]=contentType;
        }

        return Object.freeze({

            method,

            path,

            headers:Object.freeze(headers),

            body:stream?undefined:bytes
        });
    }

    return Object.freeze({sign});
}