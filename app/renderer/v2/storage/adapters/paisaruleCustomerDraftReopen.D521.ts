import {
    createCustomerWriteTransport
} from "./paisaruleCloudCustomerWriteTransport.D521";

import {
    createCustomerRecoveryController
} from "./paisaruleCustomerRecoveryController.D521";

type Transport = ReturnType<
    typeof createCustomerWriteTransport
>;

export type OwnerSession = Readonly<{

    ownerId:string;

    businessId:string;

    branchId:string;

    sessionBinding:string;

}>;

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const CUSTOMER_ID =
    /^PAISA-CUS-(?!000000$)[0-9]{6}$/;

const FIELDS = new Set([

    "fullName",
    "mobileNumber",
    "whatsapp",
    "email",
    "dateOfBirth",
    "preferredLanguage",
    "fatherOrSpouseName",
    "occupation",
    "occupationOther",
    "monthlyIncome",
    "education",
    "maritalStatus",
    "workPlace",
    "experience",
    "spouseName",
    "numberOfFamilyMembers",
    "emergencyContactName",
    "emergencyContactMobile",
    "address",
    "currentAddress",
    "permanentAddress",
    "city",
    "district",
    "state",
    "pinCode",
    "aadhaar",
    "pan",
    "voterId",
    "drivingLicence",
    "nomineeCustomerId",
    "nomineeName",
    "nomineeRelationship",
    "nomineePhoneNumber",
    "photoMediaId"

]);

function validSession(session:OwnerSession) {

    if (

        !session ||

        ![
            session.ownerId,
            session.businessId,
            session.branchId
        ].every(value=>

            typeof value==="string" &&
            UUID.test(value)

        ) ||

        typeof session.sessionBinding!=="string" ||

        !/^[a-f0-9]{64}$/.test(
            session.sessionBinding
        )

    ) {

        throw Error("AUTHENTICATED_OWNER_SESSION_REQUIRED");
    }

    return Object.freeze({...session});
}

function sameScope(a:OwnerSession,b:OwnerSession) {

    return (

        a.ownerId.toLowerCase()===
            b.ownerId.toLowerCase() &&

        a.businessId.toLowerCase()===
            b.businessId.toLowerCase() &&

        a.branchId.toLowerCase()===
            b.branchId.toLowerCase()

    );
}

function validateDraftData(value:unknown) {

    if (

        !value ||

        typeof value!=="object" ||

        Array.isArray(value)

    ) {

        throw Error("INVALID_RECOVERED_DRAFT");
    }

    const result:Record<string,string>={};

    for (const [key,item] of Object.entries(value)) {

        if (

            !FIELDS.has(key) ||

            typeof item!=="string" ||

            /^(data:|blob:)/i.test(item)

        ) {

            throw Error("UNSAFE_RECOVERED_DRAFT_FIELD");
        }

        if (

            key==="photoMediaId" &&

            item!=="" &&

            !UUID.test(item)

        ) {

            throw Error("INVALID_RECOVERED_MEDIA_ID");
        }

        result[key]=item;
    }

    return Object.freeze(result);
}

type Options={

    transport:Transport;

    getAuthenticatedSession:
        ()=>Promise<OwnerSession>;

    expectedScope:OwnerSession;

};

export function createCustomerDraftReopen({

    transport,

    getAuthenticatedSession,

    expectedScope

}:Options) {

    const expected=validSession(expectedScope);

    async function authenticate() {

        const session=validSession(

            await getAuthenticatedSession()

        );

        if (!sameScope(expected,session)) {

            throw Error("OWNER_SCOPE_CHANGED");
        }

        return session;
    }

    async function verifyUnchanged(
        before:OwnerSession
    ) {

        const after=await authenticate();

        if (

            before.sessionBinding !==
                after.sessionBinding

        ) {

            throw Error(
                "SESSION_CHANGED_DURING_RECOVERY"
            );
        }
    }

    async function discover() {

        const session=await authenticate();

        const result=await transport.discoverDrafts(

            session.sessionBinding

        );

        await verifyUnchanged(session);

        if (

            result.httpStatus!==200 ||

            result.data.success!==true ||

            !Array.isArray(result.data.drafts)

        ) {

            throw Error("DRAFT_DISCOVERY_UNAVAILABLE");
        }

        const seen=new Set<string>();

        return result.data.drafts.map(item=>{

            if (

                !item ||

                typeof item.draftId!=="string" ||

                !UUID.test(item.draftId) ||

                seen.has(
                    item.draftId.toLowerCase()
                ) ||

                ![
                    "UNFINISHED",
                    "COMMITTED"
                ].includes(item.status)

            ) {

                throw Error(
                    "INVALID_DISCOVERED_DRAFT"
                );
            }

            seen.add(
                item.draftId.toLowerCase()
            );

            return Object.freeze({

                draftId:item.draftId,

                status:item.status as
                    "UNFINISHED"|"COMMITTED"

            });
        });
    }

    async function reopen(draftId:string) {

        if (

            typeof draftId!=="string" ||

            !UUID.test(draftId)

        ) {

            throw Error("INVALID_DRAFT_ID");
        }

        const session=await authenticate();

        const result=await transport.recoverDraft(

            draftId,

            session.sessionBinding

        );

        await verifyUnchanged(session);

        if (

            result.httpStatus!==200 ||

            result.data.success!==true

        ) {

            throw Error("DRAFT_RECOVERY_UNAVAILABLE");
        }

        if (

            result.data.draftId!==undefined &&

            result.data.draftId!==draftId

        ) {

            throw Error("RECOVERED_DRAFT_ID_MISMATCH");
        }

        if (result.data.status==="COMMITTED") {

            const customerId=result.data.customerId;

            if (

                typeof customerId!=="string" ||

                !CUSTOMER_ID.test(customerId)

            ) {

                throw Error(
                    "INVALID_COMMITTED_CUSTOMER_ID"
                );
            }

            // A completed draft must never be reopened
            // as a new Customer registration.

            return Object.freeze({

                status:"COMMITTED" as const,

                draftId,

                customerId

            });
        }

        const revision=result.data.revision;

        const step=result.data.currentStep;

        if (

            result.data.status!=="DRAFT_RECOVERED" ||

            typeof revision!=="number" ||

            !Number.isSafeInteger(revision) ||

            revision<1 ||

            typeof step!=="number" ||

            !Number.isInteger(step) ||

            step<1 ||

            step>3

        ) {

            throw Error("INVALID_RECOVERED_REVISION");
        }

        const data=validateDraftData(
            result.data.data
        );

        return Object.freeze({

            status:"DRAFT_RECOVERED" as const,

            draftId,

            revision,

            currentStep:step,

            data,

            session

        });
    }

    type Recovered = Extract<
        Awaited<ReturnType<typeof reopen>>,
        {status:"DRAFT_RECOVERED"}
    >;

    async function resume(recovered:Recovered) {

        if (

            !recovered ||

            recovered.status!=="DRAFT_RECOVERED"

        ) {

            throw Error("UNFINISHED_DRAFT_REQUIRED");
        }

        const session=await authenticate();

        if (

            !sameScope(session,recovered.session) ||

            session.sessionBinding !==
                recovered.session.sessionBinding

        ) {

            throw Error(
                "RECOVER_DRAFT_WITH_CURRENT_SESSION"
            );
        }

        const controller=
            createCustomerRecoveryController({

                transport,

                draftId:recovered.draftId,

                initialRevision:
                    recovered.revision,

                initialStep:
                    recovered.currentStep,

                sessionBinding:
                    session.sessionBinding

            });

        // Wizard must hydrate recovered fields first.
        // No draft write or Customer Save starts here.

        return Object.freeze({

            data:recovered.data,

            currentStep:recovered.currentStep,

            controller

        });
    }

    return Object.freeze({

        discover,

        reopen,

        resume

    });
}