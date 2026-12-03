"use strict";

const {createHash}=require("node:crypto");

const {

    createCommittedPhotoRepository

}=require("./paisaruleCommittedPhotoRepository.D521.js");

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

const UUID=

 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

async function authenticatePhotoReadTransaction(

    client,

    authorization

) {

    const match=

        typeof authorization==="string"

        ? /^Bearer ([a-f0-9]{64})$/.exec(authorization)

        : null;

    if(!match) {

        return null;
    }

    const digest=createHash("sha256")

        .update(match[1],"utf8")

        .digest("hex");

    const result=await client.query(

        SESSION_LOOKUP_SQL,

        [digest]

    );

    if(result.rowCount!==1) {

        return null;
    }

    const row=result.rows[0];

    if(

        !UUID.test(row.owner_id || "") ||

        !UUID.test(row.business_id || "") ||

        !UUID.test(row.branch_id || "") ||

        row.revoked_at!==null ||

        !(row.expires_at instanceof Date) ||

        !(row.database_now instanceof Date) ||

        !Number.isFinite(row.expires_at.getTime()) ||

        !Number.isFinite(row.database_now.getTime()) ||

        row.expires_at.getTime()<=

            row.database_now.getTime()

    ) {

        return null;
    }

    return Object.freeze({

        role:"OWNER",

        ownerId:row.owner_id,

        businessId:row.business_id,

        branchId:row.branch_id

    });
}

function createPhotoReadAuthority({

    pool,

    assertDatabaseIdentity,

    env=process.env

}={}) {

    if(

        env.PAISARULE_PRIVATE_PHOTO_READ_RELEASE_APPROVED

            !=="1"

    ) {

        return Object.freeze({

            enabled:false,

            authorizeMediaRead:async()=>null

        });
    }

    if(

        env.RAILWAY_PROJECT_ID!==

            "f8882895-93dd-41c1-abda-e3a72b66ec75" ||

        env.RAILWAY_ENVIRONMENT_ID!==

            "f321e654-92cc-437a-9781-241e4a994b45" ||

        env.RAILWAY_SERVICE_ID!==

            "02f67f89-0d21-42aa-a24f-c54495ba32b2"

    ) {

        throw Error("PHOTO_READ_PRODUCTION_IDENTITY_DENIED");
    }

    const repository=createCommittedPhotoRepository({

        pool,

        assertDatabaseIdentity,

        authenticateTransaction:

            authenticatePhotoReadTransaction

    });

    return Object.freeze({

        enabled:true,

        authorizeMediaRead:

            repository.authorizeMediaRead

    });
}

module.exports=Object.freeze({

    authenticatePhotoReadTransaction,

    createPhotoReadAuthority

});