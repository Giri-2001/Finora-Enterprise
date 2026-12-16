"use strict";

const {isIP}=require("node:net");

const {

    createRemoteLogoutDatabaseGateway

}=require("./remoteLogoutGatewayHttp.R105.js");

const {

    createRemoteLogoutDispatch

}=require("./remoteLogoutDispatch.R107.js");

const {

    createRemoteLogoutIdentity

}=require("./remoteLogoutIdentity.R113.js");

const {

    createRemoteLogoutPersistence

}=require("./remoteLogoutPersistence.R84.js");

const {

    createRemoteLogoutResolver

}=require("./remoteLogoutResolver.R88.js");

const {

    createRemoteLogoutConflict

}=require("./remoteLogoutConflict.R89.js");

const {

    createRemoteLogoutIssue

}=require("./remoteLogoutIssue.R86.js");

const {

    createRemoteLogoutAtomic

}=require("./remoteLogoutAtomic.R96.js");

const {

    createSessionEventHub,

    createPostgresSessionListener

}=require("./remoteLogoutEvents.R97.js");

const {

    createEventReconnectSupervisor

}=require("./remoteLogoutReconnect.R98.js");

const {

    createAuthenticatedSessionStream

}=require("./remoteLogoutStream.R100.js");

const {

    createOwnerEligibleSessionRepository

}=require("../ownerEligibleSessionRepository.R100.js");

const {

    createOwnerLoginRepository

}=require("../ownerLoginRepository.R89.js");

const UUID=

    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const HEX64=/^[a-f0-9]{64}$/;

function createVerificationAdmission({

    pool,

    assertDatabaseIdentity,

    resolver,

    persistence

}={}){

    if(

        typeof pool?.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof resolver?.resolveLockedIdentity
            !=="function" ||

        typeof persistence?.consumeLimits
            !=="function"

    ){

        throw Error(
            "VERIFY_ADMISSION_DEPENDENCIES_REQUIRED"
        );
    }

    return async function admitVerification(
        input,context
    ){

        if(

            context?.trustedIngress!==true ||

            typeof context.trustedIp!=="string" ||

            !isIP(context.trustedIp) ||

            typeof input?.intentId!=="string" ||

            !UUID.test(input.intentId) ||

            typeof input.intentDigest!=="string" ||

            !HEX64.test(input.intentDigest) ||

            typeof input.challengeId!=="string" ||

            !UUID.test(input.challengeId) ||

            typeof input.code!=="string" ||

            !/^[0-9]{6}$/.test(input.code)

        ){

            return false;
        }

        let client=null;

        let begun=false;

        let discard=false;

        try{

            client=await pool.connect();

            await client.query("BEGIN");

            begun=true;

            await assertDatabaseIdentity(client);

            await client.query(

                "SET LOCAL search_path=pg_catalog,public"
            );

            await client.query(

                "SET LOCAL lock_timeout='5s'"
            );

            await client.query(

                "SET LOCAL statement_timeout='10s'"
            );

            const identity=

                await resolver.resolveLockedIdentity(

                    client,

                    input.intentId,

                    input.intentDigest
                );

            if(

                identity?.verified!==true ||

                typeof identity.ownerId!=="string" ||

                !UUID.test(identity.ownerId)

            ){

                await client.query("ROLLBACK");

                begun=false;

                return false;
            }

            // Use authoritative owner identity.
            // Caller-supplied owner IDs are ignored.

            const admitted=

                await persistence.consumeLimits(

                    client,

                    {

                        operation:"VERIFY",

                        ownerId:identity.ownerId,

                        trustedIp:
                            context.trustedIp
                    }
                );

            // Commit even a denied rate decision.
            // Otherwise attempts could be rolled back
            // indefinitely.

            await client.query("COMMIT");

            begun=false;

            return admitted===true;

        }catch{

            if(begun && client){

                try{

                    await client.query(
                        "ROLLBACK"
                    );

                }catch{

                    discard=true;
                }
            }

            return false;

        }finally{

            if(client){

                client.release(
                    discard ? true : undefined
                );
            }
        }
    };
}

function normalizeResult(result){

    if(result?.success===true){

        return result;
    }

    if(result?.status==="RATE_LIMITED"){

        return Object.freeze({

            success:false,

            status:"REMOTE_LOGOUT_RATE_LIMITED"
        });
    }

    return result;
}

function createRemoteLogoutRuntime({

    enabled=false,

    pool,

    assertDatabaseIdentity,

    gatewaySecretHex,

    recoverySecretHex,

    connectListener,

    mail

}={}){

    if(enabled!==true){

        return Object.freeze({

            enabled:false,

            async start(){

                return false;
            },

            async stop(){},

            async handle(){

                return false;
            },

            status(){

                return Object.freeze({

                    enabled:false,

                    ready:false
                });
            }
        });
    }

    if(

        typeof pool?.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof connectListener!=="function" ||

        typeof mail?.sendOtp!=="function" ||

        typeof gatewaySecretHex!=="string" ||

        !HEX64.test(gatewaySecretHex) ||

        typeof recoverySecretHex!=="string" ||

        !HEX64.test(recoverySecretHex) ||

        gatewaySecretHex===recoverySecretHex

    ){

        throw Error(
            "REMOTE_RUNTIME_DEPENDENCIES_REQUIRED"
        );
    }

    const secretHex=recoverySecretHex;

    const identities=

        createRemoteLogoutIdentity({

            secretHex
        });

    const persistence=

        createRemoteLogoutPersistence({

            secretHex
        });

    const resolver=

        createRemoteLogoutResolver({

            secretHex
        });

    const conflict=

        createRemoteLogoutConflict({

            secretHex,

            identities,

            persistence
        });

    const loginRepository=

        createOwnerLoginRepository({

            assertDatabaseIdentity,

            remoteLogoutConflict:conflict
        });

    const gateway=

        createRemoteLogoutDatabaseGateway({

            secretHex:gatewaySecretHex,

            pool,

            assertDatabaseIdentity
        });

    const admitVerification=

        createVerificationAdmission({

            pool,

            assertDatabaseIdentity,

            resolver,

            persistence
        });

    const issue=

        createRemoteLogoutIssue({

            secretHex,

            pool,

            assertDatabaseIdentity,

            resolveLockedIdentity:

                resolver.resolveLockedIdentity,

            mail
        });

    const atomic=

        createRemoteLogoutAtomic({

            secretHex,

            pool,

            assertDatabaseIdentity,

            resolveLockedIdentity:

                resolver.resolveLockedIdentity,

            admitVerification
        });

    const authority=

        createOwnerEligibleSessionRepository({

            pool,

            assertDatabaseIdentity
        });

    const hub=createSessionEventHub();

    const listener=

        createPostgresSessionListener({

            connect:connectListener,

            assertDatabaseIdentity,

            hub
        });

    const supervisor=

        createEventReconnectSupervisor({

            listener,

            hub
        });

    const streamService=

        createAuthenticatedSessionStream({

            hub,

            authenticateSession:digest=>

                authority.lookupByTokenDigest(
                    digest
                )
        });

    const dispatcher=

        createRemoteLogoutDispatch({

            enabled:true,

            gateway,

            identities,

            streamService,

            issueService:{

                async issue(input,context){

                    return normalizeResult(

                        await issue.issue(

                            input,

                            context
                        )
                    );
                }
            },

            atomicService:{

                async verifyAndLogout(
                    input,context
                ){

                    return normalizeResult(

                        await atomic.verifyAndLogout(

                            input,

                            context
                        )
                    );
                }
            }
        });

    return Object.freeze({

        enabled:true,

        loginRepository,

        start:()=>supervisor.start(),

        stop:()=>supervisor.stop(),

        handle:dispatcher.handle,

        status(){

            return Object.freeze({

                enabled:true,

                ...supervisor.status(),

                subscribers:
                    hub.status().subscribers
            });
        }
    });
}

module.exports=Object.freeze({

    createVerificationAdmission,

    normalizeResult,

    createRemoteLogoutRuntime
});