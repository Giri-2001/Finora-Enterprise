"use strict";

const {
    createHash
}=require("node:crypto");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function createAuthenticatedSessionStream({

    hub,

    authenticateSession,

    heartbeatMs=15000,

    maximumStreamMs=120000

}={}){

    if(

        typeof hub?.subscribe!=="function" ||

        typeof authenticateSession!=="function" ||

        !Number.isInteger(heartbeatMs) ||

        !Number.isInteger(maximumStreamMs) ||

        heartbeatMs<50 ||

        maximumStreamMs<heartbeatMs ||

        maximumStreamMs>300000

    ){

        throw Error(
            "SESSION_STREAM_DEPENDENCIES_REQUIRED"
        );
    }

    const failure=status=>Object.freeze({

        success:false,

        status
    });

    function validIdentity(identity){

        return (

            identity?.active===true &&

            identity.role==="OWNER" &&

            identity.revokedAt===null &&

            typeof identity.sessionId==="string" &&

            UUID.test(identity.sessionId) &&

            typeof identity.ownerId==="string" &&

            UUID.test(identity.ownerId) &&

            typeof identity.branchId==="string" &&

            UUID.test(identity.branchId)
        );
    }

    function sameIdentity(a,b){

        return (

            validIdentity(a) &&

            validIdentity(b) &&

            a.sessionId===b.sessionId &&

            a.ownerId===b.ownerId &&

            a.branchId===b.branchId &&

            a.businessId===b.businessId
        );
    }

    async function open({

        sessionToken,

        context,

        sink

    }={}){

        // Internal transport service.
        // Trusted ingress is established by
        // the server gateway, not caller JSON.
        //
        // authenticateSession must use the
        // authoritative non-renewing session lookup.
        //
        // Never expose sessionToken or its digest
        // in an event, log or public response.

        if(

            context?.trustedIngress!==true ||

            typeof sessionToken!=="string" ||

            !/^[a-f0-9]{64}$/.test(sessionToken) ||

            typeof sink?.send!=="function" ||

            typeof sink?.close!=="function"

        ){

            return failure(
                "SESSION_STREAM_INVALID"
            );
        }

        const digest=createHash("sha256")

            .update(sessionToken,"utf8")

            .digest("hex");

        let identity;

        try{

            identity=await authenticateSession(
                digest
            );

        }catch{

            return failure(
                "SESSION_STREAM_UNAVAILABLE"
            );
        }

        if(!validIdentity(identity)){

            return failure(
                "OWNER_SESSION_INVALID"
            );
        }

        let closed=false;

        let established=false;

        let pendingEvent=null;

        let unsubscribe=null;

        let heartbeat=null;

        let lifetime=null;

        let removeAbort=null;

        function close(){

            if(closed){

                return false;
            }

            closed=true;

            if(heartbeat!==null){

                clearInterval(heartbeat);

                heartbeat=null;
            }

            if(lifetime!==null){

                clearTimeout(lifetime);

                lifetime=null;
            }

            if(unsubscribe){

                unsubscribe();

                unsubscribe=null;
            }

            if(removeAbort){

                removeAbort();

                removeAbort=null;
            }

            try{

                sink.close();

            }catch{}

            return true;
        }

        function emit(event){

            if(closed){

                return false;
            }

            try{

                // Sink must provide synchronous,
                // bounded transport writes.
                // False means backpressure or failure.

                if(sink.send(event)!==true){

                    close();

                    return false;
                }

                return true;

            }catch{

                close();

                return false;
            }
        }

        function terminal(event){

            if(closed){

                return;
            }

            if(!established){

                pendingEvent=event;

                return;
            }

            emit(event);

            close();
        }

        try{

            if(context.signal?.aborted){

                close();

                return failure(
                    "SESSION_STREAM_CLOSED"
                );
            }

            if(

                typeof context.signal?.addEventListener
                    ==="function"

            ){

                context.signal.addEventListener(

                    "abort",

                    close,

                    {once:true}
                );

                removeAbort=()=>{

                    context.signal.removeEventListener(
                        "abort",
                        close
                    );
                };
            }

            // Subscribe before second validation.
            // This closes the validation/subscription
            // race for committed revocations.

            unsubscribe=hub.subscribe(

                identity.sessionId,

                event=>{

                    if(event?.type==="SESSION_REVOKED"){

                        terminal(Object.freeze({

                            type:"SESSION_REVOKED",

                            reason:"VERIFIED_REMOTE_LOGOUT"
                        }));

                    }else{

                        terminal(Object.freeze({

                            type:
                                "SESSION_REVALIDATION_REQUIRED"
                        }));
                    }
                }
            );

            const validationStarted=performance.now();

            const confirmed=
                await authenticateSession(digest);

            if(closed){

                return failure(
                    "SESSION_STREAM_CLOSED"
                );
            }

            if(

                pendingEvent ||

                !sameIdentity(
                    identity,
                    confirmed
                )

            ){

                const status=

                    pendingEvent?.type===

                    "SESSION_REVALIDATION_REQUIRED"

                        ? "SESSION_STREAM_UNAVAILABLE"

                        : "OWNER_SESSION_INVALID";

                close();

                return failure(status);
            }

            // Use authoritative database time.
            // Never extend the underlying idle session.

            const databaseNow=Date.parse(
                confirmed.databaseNow
            );

            const expiresAt=Date.parse(
                confirmed.expiresAt
            );

            const remainingMs=Math.floor(

                expiresAt-databaseNow-

                (
                    performance.now()-
                    validationStarted
                )
            );

            if(

                typeof confirmed.businessId!=="string" ||

                !UUID.test(confirmed.businessId) ||

                !Number.isFinite(databaseNow) ||

                !Number.isFinite(expiresAt) ||

                remainingMs<=0

            ){

                close();

                return failure(
                    "OWNER_SESSION_INVALID"
                );
            }

            const streamLifetimeMs=Math.min(

                maximumStreamMs,

                remainingMs
            );

            established=true;

            if(!emit(Object.freeze({

                type:"SESSION_STREAM_READY"

            }))){

                return failure(
                    "SESSION_STREAM_CLOSED"
                );
            }

            // Heartbeat is transport-only.
            // No touch, renewal or database query.

            heartbeat=setInterval(()=>{

                emit(Object.freeze({

                    type:"HEARTBEAT"
                }));

            },heartbeatMs);

            heartbeat.unref?.();

            // Bound stream lifetime. On reconnect
            // the caller must authenticate again.

            lifetime=setTimeout(()=>{

                terminal(Object.freeze({

                    type:"SESSION_REVALIDATION_REQUIRED"
                }));

            },streamLifetimeMs);

            lifetime.unref?.();

            return Object.freeze({

                success:true,

                status:"SESSION_STREAM_READY",

                close
            });

        }catch{

            close();

            return failure(
                "SESSION_STREAM_UNAVAILABLE"
            );
        }
    }

    return Object.freeze({
        open
    });
}

function encodeSessionEvent(event){

    if(event?.type==="HEARTBEAT"){

        return ": heartbeat\n\n";
    }

    if(event?.type==="SESSION_STREAM_READY"){

        return (

            "event: session-ready\n"+

            'data: {"type":"SESSION_STREAM_READY"}\n\n'
        );
    }

    if(

        event?.type==="SESSION_REVOKED" &&

        event.reason==="VERIFIED_REMOTE_LOGOUT"

    ){

        return (

            "event: session-revoked\n"+

            'data: {"type":"SESSION_REVOKED",'+

            '"reason":"VERIFIED_REMOTE_LOGOUT"}\n\n'
        );
    }

    if(

        event?.type===

        "SESSION_REVALIDATION_REQUIRED"

    ){

        return (

            "event: session-revalidate\n"+

            'data: {"type":"SESSION_REVALIDATION_REQUIRED"}\n\n'
        );
    }

    throw Error("SESSION_EVENT_NOT_ALLOWED");
}

module.exports=Object.freeze({

    createAuthenticatedSessionStream,

    encodeSessionEvent
});