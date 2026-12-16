import {
    createBrowserSessionGateway
} from "./ownerBrowserSessionGateway.R124.mjs";

import {
    createRemoteLogoutBrowserGateway
} from "../paisarule-api/remote-logout/remoteLogoutBrowserGateway.R123.mjs";

const ORIGIN="https://paisarule.com";

const SESSION="/owner/auth/session";

const TOKEN=/^[a-f0-9]{64}$/;

export function createBrowserRecoveryIntegration({

    enabled=false,

    existingFetch,

    verifiedClientIp,

    fetchImpl=globalThis.fetch

}={}){

    if(typeof existingFetch!=="function"){

        throw Error(
            "EXISTING_BROWSER_UPSTREAM_REQUIRED"
        );
    }

    if(

        enabled===true &&

        typeof verifiedClientIp!=="function"

    ){

        throw Error(
            "TRUSTED_EDGE_AUTHORITY_REQUIRED"
        );
    }

    const browser=createBrowserSessionGateway({

        existingFetch
    });

    async function validateSession({

        token,

        env,

        ctx

    }){

        if(

            typeof token!=="string" ||

            !TOKEN.test(token)

        ){

            return {

                active:false,

                definitivelyInvalid:true
            };
        }

        const checked=await existingFetch(

            new Request(ORIGIN+SESSION,{

                method:"GET",

                headers:{

                    Accept:"application/json",

                    Authorization:
                        "Bearer "+token
                }
            }),

            env,

            ctx
        );

        if(!(checked instanceof Response)){

            return {

                active:false,

                definitivelyInvalid:false
            };
        }

        const reader=checked.body?.getReader();

        if(!reader){

            return {

                active:false,

                definitivelyInvalid:false
            };
        }

        let total=0;

        const chunks=[];

        let result;

        try{

            while(true){

                const part=await reader.read();

                if(part.done){

                    break;
                }

                total+=part.value.byteLength;

                if(total>8192){

                    throw Error(
                        "SESSION_RESPONSE_LIMIT"
                    );
                }

                chunks.push(part.value);
            }

            const bytes=new Uint8Array(total);

            let offset=0;

            for(const chunk of chunks){

                bytes.set(chunk,offset);

                offset+=chunk.byteLength;
            }

            result=JSON.parse(

                new TextDecoder(
                    "utf-8",
                    {fatal:true}
                ).decode(bytes)
            );

        }catch{

            await reader.cancel()
                .catch(()=>{});

            return {

                active:false,

                definitivelyInvalid:false
            };

        }finally{

            reader.releaseLock();
        }

        if(

            checked.status===200 &&

            result?.success===true &&

            result.status==="OWNER_SESSION_VALID" &&

            result.role==="OWNER"

        ){

            return {

                active:true,

                definitivelyInvalid:false
            };
        }

        const invalid=

            checked.status===401 &&

            result?.success===false &&

            [

                "OWNER_SESSION_INVALID",

                "SESSION_INVALID"

            ].includes(result.status);

        return {

            active:false,

            definitivelyInvalid:invalid
        };
    }

    const remote=createRemoteLogoutBrowserGateway({

        enabled,

        existingFetch:browser,

        verifiedClientIp,

        fetchImpl,

        validateSession
    });

    return async function handle(request,env,ctx){

        // Keep compile-time and release gates aligned.
        // No mutation of the supplied environment.

        if(enabled!==true){

            const disabledEnv=Object.create(

                env || null
            );

            Object.defineProperty(

                disabledEnv,

                "PAISARULE_REMOTE_LOGOUT_RELEASE_APPROVED",

                {

                    value:"0",

                    enumerable:true
                }
            );

            return remote(

                request,

                disabledEnv,

                ctx
            );
        }

        return remote(request,env,ctx);
    };
}