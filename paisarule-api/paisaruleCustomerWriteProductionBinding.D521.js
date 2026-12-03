"use strict";

const {

    createIntegratedCustomerSave

} = require("./paisaruleIntegratedCustomerSave.D521.js");

function assertReleaseIdentity(env) {

    if (

        env.RAILWAY_PROJECT_ID !==
            "f8882895-93dd-41c1-abda-e3a72b66ec75" ||

        env.RAILWAY_ENVIRONMENT_ID !==
            "f321e654-92cc-437a-9781-241e4a994b45" ||

        env.RAILWAY_SERVICE_ID !==
            "02f67f89-0d21-42aa-a24f-c54495ba32b2" ||

        env.PAISARULE_OWNER_AUTH_RELEASE_APPROVED
            !== "1" ||

        env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED
            !== "1" ||

        env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED
            !== "1"

    ) {

        throw Error(
            "CUSTOMER_WRITE_RELEASE_IDENTITY_DENIED"
        );
    }
}

function assertIndependentSecret(env) {

    const secret =
        env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET;

    if (

        typeof secret !== "string" ||

        !/^[a-f0-9]{64}$/i.test(secret)

    ) {

        throw Error(
            "CUSTOMER_WRITE_SECRET_REQUIRED"
        );
    }

    const existing = [

        env.PAISARULE_CUSTOMER_GATEWAY_SECRET,

        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,

        env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX

    ];

    if (

        existing.some(value=>

            typeof value === "string" &&

            value.toLowerCase() ===
                secret.toLowerCase()

        )

    ) {

        throw Error(
            "INDEPENDENT_CUSTOMER_WRITE_SECRET_REQUIRED"
        );
    }

    return true;
}

function createCustomerWriteProductionBinding({

    pool,

    env=process.env

}={}) {

    if (

        env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED
            !== "1"

    ) {

        return createIntegratedCustomerSave({

            env

        });
    }

    assertReleaseIdentity(env);

    assertIndependentSecret(env);

    if (

        !pool ||

        typeof pool.connect !== "function"

    ) {

        throw Error(
            "PRODUCTION_DATABASE_POOL_REQUIRED"
        );
    }

    const {

        assertDatabaseIdentity

    } = require(
        "./ownerProductionReviewRuntime.D521.js"
    );

    const {

        createOwnerAuthNonceRepository

    } = require(
        "./ownerAuthNonceRepository.D521.js"
    );

    if (

        typeof assertDatabaseIdentity !== "function" ||

        typeof createOwnerAuthNonceRepository
            !== "function"

    ) {

        throw Error(
            "EXISTING_PRODUCTION_RUNTIME_REQUIRED"
        );
    }

    const nonceAdmission =
        createOwnerAuthNonceRepository({

            pool,

            assertDatabaseIdentity

        });

    if (

        !nonceAdmission ||

        typeof nonceAdmission.admit !== "function"

    ) {

        throw Error(
            "DURABLE_NONCE_ADMISSION_REQUIRED"
        );
    }

    return createIntegratedCustomerSave({

        pool,

        assertDatabaseIdentity,

        nonceAdmission,

        retentionSeconds:86400,

        env

    });
}

module.exports=Object.freeze({

    assertReleaseIdentity,

    assertIndependentSecret,

    createCustomerWriteProductionBinding

});