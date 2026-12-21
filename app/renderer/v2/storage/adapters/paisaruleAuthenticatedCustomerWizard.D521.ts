import {
    isNativeCustomerPlatform
} from "./paisaruleCloudCustomerTransport.D521";

import type {
    openNativeCustomerWizardScope
} from "./paisaruleNativeCustomerWizardScope.T3";

type NativeScopeHandle = Awaited<
    ReturnType<typeof openNativeCustomerWizardScope>
>;

import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

import {
    createCustomerWizardCloudBridge
} from "./paisaruleCustomerWizardCloudBridge.D521";

import type {
    verifyCloudCustomerSession
} from "./paisaruleCloudCustomerTransport.D521";

type VerifiedScope = Parameters<
    typeof verifyCloudCustomerSession
>[0];

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function requireAuthenticatedScope():VerifiedScope {

    const scope =
        getPaisaruleVerifiedNumberingScope();

    if (

        !scope ||

        ![
            scope.ownerId,
            scope.businessId,
            scope.branchId
        ].every(value=>

            typeof value==="string" &&
            UUID.test(value)

        ) ||

        typeof scope.binding!=="string" ||

        !/^[a-f0-9]{64}$/.test(scope.binding)

    ) {

        throw Error(
            "AUTHENTICATED_CUSTOMER_SCOPE_REQUIRED"
        );
    }

    return Object.freeze({

        ownerId:scope.ownerId,

        businessId:scope.businessId,

        branchId:scope.branchId,

        binding:scope.binding

    });
}

export async function openAuthenticatedCustomerWizard(
    nativeScope?: NativeScopeHandle
) {
    const native = isNativeCustomerPlatform();

    if (native !== Boolean(nativeScope)) {
        throw Error("CUSTOMER_WIZARD_PLATFORM_SCOPE_MISMATCH");
    }

    const getCurrentScope = nativeScope
        ? () => nativeScope.getCurrentScope()
        : requireAuthenticatedScope;


    const initialScope =
        getCurrentScope();

    return createCustomerWizardCloudBridge({

        expectedScope:{

            ownerId:initialScope.ownerId,

            businessId:initialScope.businessId,

            branchId:initialScope.branchId

        },

        getCurrentScope:
            getCurrentScope

    });
}
