"use strict";

const CHANNEL=
    "paisarule_owner_session_revoked_v1";

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function createSessionEventHub({

    maxSubscribers=10000,

    maxPerSession=8

}={}){

    if(
        !Number.isInteger(maxSubscribers) ||
        maxSubscribers<1 ||
        !Number.isInteger(maxPerSession) ||
        maxPerSession<1
    ){
        throw Error("INVALID_EVENT_LIMITS");
    }

    const sessions=new Map();

    let total=0;

    let ready=false;

    function detach(sessionId,callback){

        const group=sessions.get(sessionId);

        if(!group || !group.delete(callback)){
            return false;
        }

        total--;

        if(group.size===0){
            sessions.delete(sessionId);
        }

        return true;
    }

    function deliver(sessionId,event){

        const group=sessions.get(sessionId);

        if(!group){
            return 0;
        }

        const callbacks=[...group];

        // Remove before delivery to prevent replay
        // and reentrant duplicate delivery.

        sessions.delete(sessionId);

        total-=group.size;

        for(const callback of callbacks){

            try{

                const result=callback(event);

                if(result?.then){
                    Promise.resolve(result)
                        .catch(()=>{});
                }

            }catch{}
        }

        return callbacks.length;
    }

    function invalidate(){

        ready=false;

        const event=Object.freeze({

            type:"SESSION_REVALIDATION_REQUIRED"
        });

        for(const sessionId of [...sessions.keys()]){

            deliver(sessionId,event);
        }
    }

    function setReady(value){

        if(value===true){

            ready=true;

        }else{

            invalidate();
        }
    }

    function subscribe(sessionId,callback){

        // INTERNAL API ONLY.
        //
        // sessionId must come from authenticated
        // server session authority, never directly
        // from an untrusted HTTP request.

        if(
            !ready ||
            typeof sessionId!=="string" ||
            !UUID.test(sessionId) ||
            typeof callback!=="function"
        ){
            throw Error("EVENT_SUBSCRIPTION_UNAVAILABLE");
        }

        let group=sessions.get(sessionId);

        if(
            total>=maxSubscribers ||
            (group && group.size>=maxPerSession)
        ){
            throw Error("EVENT_SUBSCRIPTION_LIMIT");
        }

        if(group?.has(callback)){
            throw Error("DUPLICATE_SUBSCRIPTION");
        }

        if(!group){

            group=new Set();

            sessions.set(sessionId,group);
        }

        group.add(callback);

        total++;

        let closed=false;

        return ()=>{

            if(closed){
                return false;
            }

            closed=true;

            return detach(sessionId,callback);
        };
    }

    function acceptNotification(message){

        if(
            !ready ||
            message?.channel!==CHANNEL ||
            typeof message.payload!=="string" ||
            message.payload.length>512
        ){
            return 0;
        }

        let data;

        try{

            data=JSON.parse(message.payload);

        }catch{

            return 0;
        }

        if(
            !data ||
            typeof data!=="object" ||
            Array.isArray(data) ||
            Object.keys(data).length!==2 ||
            typeof data.sessionId!=="string" ||
            !UUID.test(data.sessionId) ||
            data.reason!=="VERIFIED_REMOTE_LOGOUT"
        ){
            return 0;
        }

        return deliver(

            data.sessionId,

            Object.freeze({

                type:"SESSION_REVOKED",

                reason:"VERIFIED_REMOTE_LOGOUT"
            })
        );
    }

    function status(){

        return Object.freeze({

            ready,

            subscribers:total,

            sessions:sessions.size
        });
    }

    return Object.freeze({

        subscribe,

        acceptNotification,

        setReady,

        invalidate,

        status
    });
}

function createPostgresSessionListener({

    connect,

    assertDatabaseIdentity,

    hub

}={}){

    if(
        typeof connect!=="function" ||
        typeof assertDatabaseIdentity!=="function" ||
        typeof hub?.acceptNotification!=="function" ||
        typeof hub?.setReady!=="function" ||
        typeof hub?.invalidate!=="function"
    ){
        throw Error("EVENT_LISTENER_DEPENDENCIES_REQUIRED");
    }

    let current=null;

    let starting=null;

    let generation=0;

    async function dispose(state){

        if(state.disposed){
            return;
        }

        state.disposed=true;

        state.client.removeListener(
            "notification",
            state.notification
        );

        // Keep the error handler attached until
        // the dedicated connection has closed.

        try{

            await state.client.end();

        }catch{}

        state.client.removeListener(
            "error",
            state.failure
        );

        state.client.removeListener(
            "end",
            state.failure
        );
    }

    function start(){

        if(starting){
            return starting;
        }

        if(current){
            return Promise.resolve(true);
        }

        const attempt=++generation;

        const work=async()=>{

            let state;

            try{

                // Must return a NEW dedicated pg.Client.
                // Do not reuse a business transaction.

                const client=await connect();

                state={

                    client,

                    disposed:false,

                    notification:null,

                    failure:null
                };

                state.notification=message=>{

                    if(current===state){

                        hub.acceptNotification(
                            message
                        );
                    }
                };

                state.failure=()=>{

                    if(current===state){

                        current=null;

                        generation++;

                        hub.invalidate();

                        void dispose(state);
                    }
                };

                client.on(
                    "notification",
                    state.notification
                );

                client.on(
                    "error",
                    state.failure
                );

                client.on(
                    "end",
                    state.failure
                );

                if(attempt!==generation){

                    await dispose(state);

                    return false;
                }

                current=state;

                await assertDatabaseIdentity(
                    client
                );

                await client.query(
                    "LISTEN "+CHANNEL
                );

                if(
                    current!==state ||
                    attempt!==generation
                ){

                    await dispose(state);

                    return false;
                }

                hub.setReady(true);

                return true;

            }catch{

                if(current===state){

                    current=null;
                }

                hub.invalidate();

                if(state){

                    await dispose(state);
                }

                return false;
            }
        };

        starting=work().finally(()=>{

            starting=null;
        });

        return starting;
    }

    async function stop(){

        generation++;

        const state=current;

        current=null;

        hub.invalidate();

        if(state){

            await dispose(state);
        }

        if(starting){

            await starting;
        }
    }

    return Object.freeze({

        start,

        stop
    });
}

module.exports=Object.freeze({

    CHANNEL,

    createSessionEventHub,

    createPostgresSessionListener
});