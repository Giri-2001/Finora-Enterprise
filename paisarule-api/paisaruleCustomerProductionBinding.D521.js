"use strict";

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

const {
    createPaisaruleCustomerReadBinding
} = require(
    "./paisaruleCustomerReadBinding.D521.js"
);

const ROUTE =
    "/owner/storage/customers/read";

function createCustomerProductionBinding({

    pool,

    env = process.env

} = {}) {

    const enabled =

        env.PAISARULE_CUSTOMER_READ_RELEASE_APPROVED === "1";

    function disabled(req,res) {

        if (
            String(req?.url || "").split("?")[0]
                !== ROUTE
        ) {
            return false;
        }

        res.writeHead(503,{

            "Content-Type":
                "application/json; charset=utf-8",

            "Cache-Control":"no-store",

            "X-Content-Type-Options":"nosniff"
        });

        res.end(JSON.stringify({

            success:false,

            error:"CUSTOMER_STORAGE_UNAVAILABLE"

        }));

        return true;
    }

    if (!enabled) {

        return Object.freeze({

            enabled:false,

            handle:async (req,res)=>
                disabled(req,res)

        });
    }

    if (

        env.RAILWAY_PROJECT_ID !==
            "f8882895-93dd-41c1-abda-e3a72b66ec75" ||

        env.RAILWAY_ENVIRONMENT_ID !==
            "f321e654-92cc-437a-9781-241e4a994b45" ||

        env.RAILWAY_SERVICE_ID !==
            "02f67f89-0d21-42aa-a24f-c54495ba32b2" ||

        env.PAISARULE_OWNER_AUTH_RELEASE_APPROVED !== "1" ||

        env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED !== "1" ||

        env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED !== "1"

    ) {

        throw Error(
            "CUSTOMER_RELEASE_IDENTITY_DENIED"
        );
    }

    const secret =
        env.PAISARULE_CUSTOMER_GATEWAY_SECRET;

    if (

        typeof secret !== "string" ||

        !/^[a-f0-9]{64}$/i.test(secret) ||

        [

            env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,

            env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX

        ].some(value=>

            typeof value === "string" &&

            value.toLowerCase() ===
                secret.toLowerCase()

        )

    ) {

        throw Error(
            "INDEPENDENT_CUSTOMER_GATEWAY_SECRET_REQUIRED"
        );
    }

    const nonceAdmission =
        createOwnerAuthNonceRepository({

            pool,

            assertDatabaseIdentity

        });

    const binding =
        createPaisaruleCustomerReadBinding({

            pool,

            assertDatabaseIdentity,

            secretHex:secret,

            nonceAdmission

        });

    return Object.freeze({

        enabled:true,

        handle:binding.handle

    });
}

module.exports = Object.freeze({

    createCustomerProductionBinding

});