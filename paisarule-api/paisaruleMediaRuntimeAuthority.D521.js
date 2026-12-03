"use strict";

const {
    createHash,
    createHmac
}=require("node:crypto");

const {
    createLimitedCustomerWriteAuthority
}=require("./paisaruleCustomerLimitedAuthority.D521.js");

const {
    createTransactionWriteGuard,
    runWithCustomerRequest
}=require("./paisaruleCustomerTransactionGuard.D521.js");

const SESSION_LOOKUP_SQL=`

WITH db_clock AS MATERIALIZED (
  SELECT clock_timestamp() AS server_now
)
SELECT
  s.owner_id,
  s.branch_id,
  b.business_id,
  p.owner_name,
  p.business_name,
  s.created_at AS login_at,
  s.revoked_at,
  s.expires_at,
  t.server_now AS database_now
FROM public.paisarule_owner_sessions s

JOIN public.paisarule_owner_credentials c
  ON c.registration_intent_id=s.owner_id

JOIN public.paisarule_registration_applications a
  ON a.registration_intent_id=c.registration_intent_id
 AND a.branch_id=s.branch_id

JOIN public.paisarule_registration_application_profiles p
  ON p.registration_intent_id=c.registration_intent_id

JOIN public.paisarule_owner_username_reservations u
  ON u.registration_intent_id=c.registration_intent_id
 AND u.username=p.username

JOIN public.paisarule_businesses b
  ON b.registration_intent_id=c.registration_intent_id
 AND b.business_id=a.business_id

JOIN public.paisarule_branches br
  ON br.registration_intent_id=c.registration_intent_id
 AND br.branch_id=a.branch_id
 AND br.business_id=b.business_id

CROSS JOIN db_clock t

WHERE s.token_digest=$1
  AND s.revoked_at IS NULL
  AND s.expires_at > t.server_now
  AND a.approval_status IN ('APPROVED','SELF_REGISTERED')
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'

`;

const DOMAIN="PAISARULE_MEDIA_REQUEST_V1";

const PREFIX="/owner/storage/customers/media/";

const ROUTES=new Set([

    PREFIX+"start",

    PREFIX+"status",

    PREFIX+"part",

    PREFIX+"finish",

    PREFIX+"replace"

]);

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

function createMediaNonceAdmission({

    secretHex,

    nonceAdmission

}) {

    if(

        !SHA.test(secretHex || "") ||

        typeof nonceAdmission?.admit!=="function"

    ) {

        throw Error("MEDIA_NONCE_RUNTIME_REQUIRED");
    }

    const key=Buffer.from(secretHex,"hex");

    return async function admitNonce(input) {

        if(

            !input ||

            input.domain!==DOMAIN ||

            !UUID.test(input.nonce || "") ||

            !Number.isSafeInteger(input.timestamp) ||

            input.timestamp<1

        ) {

            return false;
        }

        const nonceKey=createHmac(

            "sha256",key

        ).update(

            DOMAIN+"\0NONCE\0"+input.nonce,

            "utf8"

        ).digest("hex");

        return await nonceAdmission.admit({

            nonceKey,

            signedTimestamp:

                Math.floor(input.timestamp/1000),

            maxClockSkewSeconds:30,

            ttlSeconds:90

        })===true;
    };
}

function createMediaRuntimeAuthority({

    pool,

    assertDatabaseIdentity,

    env=process.env,

    now=Date.now

}) {

    if(

        typeof pool?.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function"

    ) {

        throw Error("MEDIA_RUNTIME_BINDINGS_REQUIRED");
    }

    const limitedAuthority=

        createLimitedCustomerWriteAuthority({

            env,

            now

        });

    async function authorizeMedia(scope,req) {

        if(

            env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED
                !=="1" ||

            env.PAISARULE_CUSTOMER_MEDIA_RELEASE_APPROVED
                !=="1" ||

            !scope ||

            scope.role!=="OWNER" ||

            req?.method!=="POST" ||

            !ROUTES.has(req.url)

        ) {

            return false;
        }

        // Reuse the exact limited Owner scope and
        // expiry policy without changing its routes.
        // This is a policy check, not an HTTP dispatch.

        return limitedAuthority(scope,{

            method:"POST",

            url:"/owner/storage/customers/save"

        });
    }

    const guard=createTransactionWriteGuard({

        authorizeWrite:authorizeMedia

    });

    const authorities=new WeakMap();

    async function lookup(client,authorization) {

        const match=

            typeof authorization==="string" ?

                /^Bearer ([a-f0-9]{64})$/.exec(
                    authorization
                ) :

                null;

        if(!match) {

            throw Error("MEDIA_SESSION_REQUIRED");
        }

        const digest=createHash("sha256")

            .update(match[1],"utf8")

            .digest("hex");

        const result=await client.query(

            SESSION_LOOKUP_SQL,

            [digest]

        );

        if(result.rowCount!==1) {

            throw Error("MEDIA_SESSION_INVALID");
        }

        const row=result.rows[0];

        const scope=Object.freeze({

            role:"OWNER",

            ownerId:row.owner_id,

            businessId:row.business_id,

            branchId:row.branch_id

        });

        if(

            !UUID.test(scope.ownerId || "") ||

            !UUID.test(scope.businessId || "") ||

            !UUID.test(scope.branchId || "") ||

            row.revoked_at!==null ||

            !(row.expires_at instanceof Date) ||

            !(row.database_now instanceof Date) ||

            !Number.isFinite(
                row.expires_at.getTime()
            ) ||

            !Number.isFinite(
                row.database_now.getTime()
            ) ||

            row.expires_at.getTime()<=
                row.database_now.getTime()

        ) {

            throw Error("MEDIA_SESSION_INVALID");
        }

        return scope;
    }

    // Only the verified server authentication bridge
    // may invoke this function. Never expose it as
    // a browser-callable endpoint.

    async function authenticateOwner(

        authorization,

        route

    ) {

        if(!ROUTES.has(route)) {

            return null;
        }

        const client=await pool.connect();

        let discard=false;

        try {

            await assertDatabaseIdentity(client);

            const scope=await lookup(

                client,authorization

            );

            const req=Object.freeze({

                method:"POST",

                url:route,

                headers:Object.freeze({

                    authorization

                })

            });

            if(

                await authorizeMedia(scope,req)!==true

            ) {

                return null;
            }

            const authority=Object.freeze({});

            authorities.set(authority,{

                req,

                scope

            });

            return Object.freeze({

                role:"OWNER",

                authority

            });

        } catch {

            discard=true;

            return null;

        } finally {

            client.release(discard);
        }
    }

    function sameScope(a,b) {

        return a.ownerId===b.ownerId &&

            a.businessId===b.businessId &&

            a.branchId===b.branchId;
    }

    async function authorizeTransaction(

        client,

        authority

    ) {

        const admitted=authorities.get(authority);

        if(!admitted) {

            throw Error("VERIFIED_MEDIA_AUTHORITY_REQUIRED");
        }

        const scope=await lookup(

            client,

            admitted.req.headers.authorization

        );

        if(!sameScope(scope,admitted.scope)) {

            throw Error("MEDIA_SESSION_SCOPE_CHANGED");
        }

        await runWithCustomerRequest(

            admitted.req,

            ()=>guard(client,scope)

        );

        return scope;
    }

    async function authenticateScope(authority) {

        const admitted=authorities.get(authority);

        if(!admitted) {

            throw Error("VERIFIED_MEDIA_AUTHORITY_REQUIRED");
        }

        const client=await pool.connect();

        let discard=false;

        try {

            await assertDatabaseIdentity(client);

            const scope=await lookup(

                client,

                admitted.req.headers.authorization

            );

            if(

                !sameScope(scope,admitted.scope) ||

                await authorizeMedia(

                    scope,admitted.req

                )!==true

            ) {

                throw Error("MEDIA_AUTHORITY_EXPIRED");
            }

            return scope;

        } catch(error) {

            discard=true;

            throw error;

        } finally {

            client.release(discard);
        }
    }

    return Object.freeze({

        authenticateOwner,

        authorizeTransaction,

        authenticateScope

    });
}

module.exports=Object.freeze({

    createMediaNonceAdmission,

    createMediaRuntimeAuthority

});