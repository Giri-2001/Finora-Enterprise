"use strict";

// PAISARULE D521 TASK6 R10 C
// Server-side composition of Customer storage.
// Existing authentication modules are unchanged.

const {
    createPaisaruleCloudCustomerReadRepository
} = require(
    "./paisaruleCloudCustomerReadRepository.D521.js"
);

const {
    createPaisaruleCustomerReadHttp
} = require(
    "./paisaruleCustomerReadHttp.D521.js"
);

const {
    createCustomerGatewayVerifier
} = require(
    "./paisaruleCustomerGatewayVerifier.D521.js"
);

function createPaisaruleCustomerReadBinding({

    pool,

    assertDatabaseIdentity,

    secretHex,

    nonceAdmission

} = {}) {

    const repository =
        createPaisaruleCloudCustomerReadRepository({

            pool,

            assertDatabaseIdentity

        });

    const verifyGatewayRequest =
        createCustomerGatewayVerifier({

            secretHex,

            nonceAdmission

        });

    return createPaisaruleCustomerReadHttp({

        repository,

        verifyGatewayRequest

    });
}

module.exports = Object.freeze({

    createPaisaruleCustomerReadBinding

});