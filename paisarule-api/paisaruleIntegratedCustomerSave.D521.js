"use strict";

const {
    createCustomerWriteBinding
} = require("./paisaruleCustomerWriteBinding.D521.js");

const {

    buildValidatedProfile,

    resolveVerifiedMedia

} = require("./paisaruleCustomerAtomicDependencies.D521.js");

function createIntegratedCustomerSave(
    options = {}
) {

    if (
        Object.hasOwn(
            options,"buildValidatedProfile"
        ) ||
        Object.hasOwn(
            options,"resolveVerifiedMedia"
        )
    ) {

        throw Error(
            "CUSTOMER_DEPENDENCY_OVERRIDE_DENIED"
        );
    }

    return createCustomerWriteBinding({

        ...options,

        buildValidatedProfile,

        resolveVerifiedMedia

    });
}

module.exports = Object.freeze({

    createIntegratedCustomerSave

});