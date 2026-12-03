"use strict";

function createMediaLockPool({

    Pool,

    env=process.env,

    onError=()=>{}

}={}) {

    const enabled=

        env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED==="1" &&

        env.PAISARULE_CUSTOMER_MEDIA_RELEASE_APPROVED==="1" &&

        env.PAISARULE_INTERNAL_STORAGE_RELEASE_APPROVED==="1";

    if(!enabled) {

        return null;
    }

    if(

        env.RAILWAY_PROJECT_ID!==
            "f8882895-93dd-41c1-abda-e3a72b66ec75" ||

        env.RAILWAY_ENVIRONMENT_ID!==
            "f321e654-92cc-437a-9781-241e4a994b45" ||

        env.RAILWAY_SERVICE_ID!==
            "02f67f89-0d21-42aa-a24f-c54495ba32b2"

    ) {

        throw Error("MEDIA_LOCK_POOL_IDENTITY_DENIED");
    }

    if(

        typeof Pool!=="function" ||

        typeof env.DATABASE_URL!=="string" ||

        !env.DATABASE_URL.trim()

    ) {

        throw Error("MEDIA_LOCK_DATABASE_REQUIRED");
    }

    const raw=

        env.PAISARULE_MEDIA_LOCK_POOL_MAX || "3";

    if(!/^[1-9][0-9]*$/.test(raw)) {

        throw Error("INVALID_MEDIA_LOCK_POOL_LIMIT");
    }

    const max=Number(raw);

    if(

        !Number.isSafeInteger(max) ||

        max<1 ||

        max>10

    ) {

        throw Error("INVALID_MEDIA_LOCK_POOL_LIMIT");
    }

    const pool=new Pool({

        connectionString:env.DATABASE_URL,

        max,

        connectionTimeoutMillis:4000,

        idleTimeoutMillis:10000,

        query_timeout:4000,

        application_name:"paisarule-media-lock"

    });

    pool.on("error",()=>{

        onError("PAISARULE_MEDIA_LOCK_IDLE_CLIENT_ERROR");

    });

    return pool;
}

module.exports=Object.freeze({

    createMediaLockPool

});