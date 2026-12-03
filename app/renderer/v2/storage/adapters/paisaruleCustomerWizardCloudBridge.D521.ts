import {
    verifyCloudCustomerSession
} from "./paisaruleCloudCustomerTransport.D521";

import {
    createCustomerWriteTransport
} from "./paisaruleCloudCustomerWriteTransport.D521";

import {
    createCustomerRecoveryController
} from "./paisaruleCustomerRecoveryController.D521";

import {
    createCustomerDraftReopen,
    type OwnerSession
} from "./paisaruleCustomerDraftReopen.D521";

type ExistingScope = Parameters<
    typeof verifyCloudCustomerSession
>[0];

type Transport = ReturnType<
    typeof createCustomerWriteTransport
>;

type Options = {

    expectedScope: Readonly<{

        ownerId:string;

        businessId:string;

        branchId:string;

    }>;

    getCurrentScope:
        ()=>ExistingScope | Promise<ExistingScope>;

    transport?:Transport;

};

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export async function createCustomerWizardCloudBridge({

    expectedScope,

    getCurrentScope,

    transport=createCustomerWriteTransport()

}:Options) {

    if (

        !expectedScope ||

        typeof getCurrentScope!=="function" ||

        ![
            expectedScope.ownerId,
            expectedScope.businessId,
            expectedScope.branchId
        ].every(value=>

            typeof value==="string" &&
            UUID.test(value)

        )

    ) {

        throw Error("VERIFIED_OWNER_SCOPE_REQUIRED");
    }

    const expected=Object.freeze({

        ...expectedScope

    });

    let disposed=false;

    let busy=false;

    let activeController:
        ReturnType<
            typeof createCustomerRecoveryController
        > | null=null;

    function validateScope(
        scope:ExistingScope
    ):ExistingScope {

        if (

            !scope ||

            scope.ownerId!==expected.ownerId ||

            scope.businessId!==expected.businessId ||

            scope.branchId!==expected.branchId ||

            typeof scope.binding!=="string" ||

            !/^[a-f0-9]{64}$/.test(scope.binding)

        ) {

            throw Error("OWNER_SESSION_SCOPE_MISMATCH");
        }

        return Object.freeze({

            ownerId:scope.ownerId,

            businessId:scope.businessId,

            branchId:scope.branchId,

            binding:scope.binding

        });
    }

    async function authenticate():Promise<OwnerSession> {

        if (disposed) {

            throw Error("WIZARD_BRIDGE_DISPOSED");
        }

        const scope=validateScope(

            await getCurrentScope()

        );

        // Existing function returns Promise<void>.
        // Successful verification confirms this scope.

        await verifyCloudCustomerSession(scope);

        const after=validateScope(

            await getCurrentScope()

        );

        if (

            disposed ||

            after.binding!==scope.binding

        ) {

            throw Error(
                "SESSION_CHANGED_DURING_VERIFICATION"
            );
        }

        return Object.freeze({

            ownerId:scope.ownerId,

            businessId:scope.businessId,

            branchId:scope.branchId,

            sessionBinding:scope.binding

        });
    }

    const initialSession=await authenticate();

    const recovery=createCustomerDraftReopen({

        transport,

        expectedScope:initialSession,

        getAuthenticatedSession:authenticate

    });

    function assertAvailable() {

        if (disposed) {

            throw Error("WIZARD_BRIDGE_DISPOSED");
        }

        if (busy) {

            throw Error("WIZARD_BRIDGE_BUSY");
        }

        if (activeController) {

            throw Error("ACTIVE_CUSTOMER_DRAFT_EXISTS");
        }
    }

    async function discover() {

        if (disposed) {

            throw Error("WIZARD_BRIDGE_DISPOSED");
        }

        const result=await recovery.discover();

        if (disposed) {

            throw Error("WIZARD_BRIDGE_DISPOSED");
        }

        return result;
    }

    async function startNew() {

        assertAvailable();

        busy=true;

        try {

            const session=await authenticate();

            if (disposed) {

                throw Error("WIZARD_BRIDGE_DISPOSED");
            }

            const draftId=crypto.randomUUID();

            activeController=
                createCustomerRecoveryController({

                    transport,

                    draftId,

                    sessionBinding:
                        session.sessionBinding

                });

            return Object.freeze({

                draftId,

                controller:activeController

            });

        } finally {

            busy=false;
        }
    }

    async function resumeExisting(draftId:string) {

        assertAvailable();

        busy=true;

        try {

            const recovered=
                await recovery.reopen(draftId);

            if (disposed) {

                throw Error("WIZARD_BRIDGE_DISPOSED");
            }

            if (recovered.status==="COMMITTED") {

                return recovered;
            }

            const resumed=
                await recovery.resume(recovered);

            if (disposed) {

                resumed.controller.dispose();

                throw Error("WIZARD_BRIDGE_DISPOSED");
            }

            activeController=resumed.controller;

            return Object.freeze({

                status:"DRAFT_RECOVERED" as const,

                draftId,

                revision:recovered.revision,

                currentStep:resumed.currentStep,

                data:resumed.data,

                controller:resumed.controller

            });

        } finally {

            busy=false;
        }
    }

    function closeActiveDraft() {

        activeController?.dispose();

        activeController=null;
    }

    function dispose() {

        disposed=true;

        closeActiveDraft();
    }

    return Object.freeze({

        discover,

        startNew,

        resumeExisting,

        closeActiveDraft,

        dispose

    });
}