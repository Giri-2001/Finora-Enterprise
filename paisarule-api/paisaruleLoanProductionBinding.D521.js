"use strict";

// PAISARULE D521 - TASK H
// Loan production composition.
// Existing owner eligibility SQL remains authoritative.
// No subscription or wallet operation charges.
// No local database identity fallback.

const path=require("node:path");

const PRODUCTION_IDENTITY=Object.freeze({

    RAILWAY_PROJECT_ID:
        "f8882895-93dd-41c1-abda-e3a72b66ec75",

    RAILWAY_ENVIRONMENT_ID:
        "f321e654-92cc-437a-9781-241e4a994b45",

    RAILWAY_SERVICE_ID:
        "02f67f89-0d21-42aa-a24f-c54495ba32b2"
});

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const OPERATIONS=new Set([
    "COLLECTION_QUOTE",
    "COLLECTION_SAVE",
    "COLLECTION_LIST",
    "COLLECTION_RECOVER",
    "COLLECTION_DISCOVER",
    "COLLECTION_PREPARE",
    "COLLECTION_CANCEL",
    "COLLECTION_ACKNOWLEDGE",

    "CREATE",

    "SAVE", "REMOVE_DOCUMENT", "REJECT_DRAFT",

    "GET",

    "LIST_UNFINISHED","LIST_REJECTED","FINAL_COMMIT","RECOVER_FINAL","LIST_CUSTOMER_LOANS","GET_LOAN_DETAILS","LIST_BRANCH_LOANS","LIST_COMMITTED_CONFIRMATIONS"
]);

function productionIdentityMatches(env){

    return Object.entries(
        PRODUCTION_IDENTITY
    ).every(([key,value])=>
        env[key]===value
    );
}

function releaseAllowed(env){

    return (

        productionIdentityMatches(env) &&

        env.PAISARULE_LOAN_DRAFT_RELEASE_APPROVED==="1" &&

        env.PAISARULE_OWNER_AUTH_RELEASE_APPROVED==="1" &&

        env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED==="1" &&

        env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED==="1"
    );
}

function independentSecret(env){

    const secret=
        env.PAISARULE_LOAN_DRAFT_GATEWAY_SECRET;

    if(
        typeof secret!=="string" ||
        !/^[a-f0-9]{64}$/.test(secret)
    ){

        return false;
    }

    const existing=[

        env.PAISARULE_CUSTOMER_GATEWAY_SECRET,

        env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET,

        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,

        env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX,

        env.PAISARULE_OWNER_EMAIL_ENCRYPTION_KEY_HEX
    ];

    return !existing.some(value=>

        typeof value==="string" &&

        value.toLowerCase()===secret
    );
}

function createLoanProductionPolicy(env){

    return async function authorizeOperation(
        client,scope,operation
    ){

        // Called only after the authoritative
        // database session lookup has succeeded.

        const allowed=(

            releaseAllowed(env) &&

            OPERATIONS.has(operation) &&

            (
                !operation.startsWith("COLLECTION_") ||
                env.PAISARULE_COLLECTIONS_RELEASE_APPROVED==="1"
            ) &&

            typeof client?.query==="function" &&

            scope?.role==="OWNER" &&

            [scope.ownerId,
             scope.businessId,
             scope.branchId].every(value=>

                typeof value==="string" &&

                UUID.test(value)
            )
        );

        return Object.freeze({

            readAllowed:allowed,

            writeAllowed:allowed && !["COLLECTION_QUOTE","COLLECTION_LIST","COLLECTION_RECOVER","COLLECTION_DISCOVER","LIST_REJECTED","RECOVER_FINAL","LIST_CUSTOMER_LOANS","GET_LOAN_DETAILS","LIST_BRANCH_LOANS","LIST_COMMITTED_CONFIRMATIONS"].includes(operation)
        });
    };
}

function createLoanProductionBinding({

    pool,

    env=process.env,



    resolveCustomer=require(
        "./paisaruleLoanCustomerAdapter.D521.cjs"
    ).resolveLoanCustomer

}={}){

    const {
        createLoanDraftNodeHttp
    }=require("./paisaruleLoanDraftNodeHttp.D521.js");

    const disabled=()=>Object.freeze({

        enabled:false,

        handle:createLoanDraftNodeHttp()
    });

    // Missing or invalid release configuration
    // must not interrupt unrelated server routes.

    if(!releaseAllowed(env)){

        return disabled();
    }

    if(
        typeof pool?.connect!=="function" ||
        !independentSecret(env)
    ){

        return disabled();
    }

    const {
        assertDatabaseIdentity
    }=require("./ownerProductionReviewRuntime.D521.js");

    const {
        createLoanNonceRepository
    }=require("./paisaruleLoanNonceRepository.D521.js");

    const {
        createLoanSignedGatewayCore
    }=require("./paisaruleLoanSignedGatewayCore.D521.js");

    const {
        createLoanAuthenticatedTransaction
    }=require("./paisaruleLoanAuthenticatedTransaction.D521.js");

    const {
        createLoanSignedRequestHandler
    }=require("./paisaruleLoanSignedRequestHandler.D521.js");

    const configuredSecret=
        env.PAISARULE_LOAN_DRAFT_GATEWAY_SECRET;

    const isReleased=()=>

        releaseAllowed(env) &&

        independentSecret(env) &&

        env.PAISARULE_LOAN_DRAFT_GATEWAY_SECRET===
            configuredSecret;

    const nonceAdmission=createLoanNonceRepository({

        pool,

        assertDatabaseIdentity
    });

    const secret=Buffer.from(
        configuredSecret,"hex"
    );

    const gateway=createLoanSignedGatewayCore({

        secret,

        nonceAdmission
    });

    const {
        resolveVerifiedCollectionContract
    }=require("./paisaruleMaturityContractResolver.D521.cjs");

    const transaction=createLoanAuthenticatedTransaction({
        resolveVerifiedCollectionContract,

        pool,

        assertDatabaseIdentity,

        authorizeOperation:
            createLoanProductionPolicy(env),

        isReleased
    });

    const {
        createLoanFinalRuntime
    }=require("./paisaruleLoanFinalRuntime.D521.cjs");

    const finalRuntime=createLoanFinalRuntime({

        pool,

        assertDatabaseIdentity,

        async authorizeOwnerWrite(client,scope,operation){

            if(operation!=="FINAL_COMMIT" ||
               await isReleased()!==true ||
               env.PAISARULE_LOAN_FINAL_COMMIT_RELEASE_APPROVED!=="1"){

                return false;
            }

            // Reuse the production Owner policy and
            // the same locked eligibility checks as
            // Customer writes. No subscription assertion.

            const permission=await createLoanProductionPolicy(
                env
            )(client,scope,operation);

            return permission.readAllowed===true &&
                permission.writeAllowed===true;
        },

        resolveCustomer,

        isReleased:()=>

            isReleased() &&

            env.PAISARULE_LOAN_FINAL_COMMIT_RELEASE_APPROVED==="1"
    });

    // PAISARULE PRIVATE LOAN DOCUMENT COMPOSITION
    let documentRuntime=null;
    let documentReadRuntime=null;

    const documentSecret=env.PAISARULE_LOAN_DOCUMENT_STORAGE_SECRET_HEX;
    const rawDocumentLimit=env.PAISARULE_LOAN_DOCUMENT_MAX_BYTES;
    const maxFileBytes=Number(rawDocumentLimit);

    const otherSecrets=[
        configuredSecret,
        env.PAISARULE_CUSTOMER_GATEWAY_SECRET,
        env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET,
        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,
        env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX,
        env.PAISARULE_OWNER_EMAIL_ENCRYPTION_KEY_HEX
    ];

    const validDocumentConfiguration=
        typeof documentSecret==="string" &&
        /^[a-f0-9]{64}$/.test(documentSecret) &&
        !otherSecrets.some(value=>
            typeof value==="string" &&
            value.toLowerCase()===documentSecret
        ) &&
        typeof rawDocumentLimit==="string" &&
        /^[1-9][0-9]*$/.test(rawDocumentLimit) &&
        Number.isSafeInteger(maxFileBytes) &&
        maxFileBytes<=8388608;

    const documentReleased=()=>
        isReleased() &&
        validDocumentConfiguration &&
        env.PAISARULE_LOAN_DOCUMENT_STORAGE_RELEASE_APPROVED==="1" &&
        env.PAISARULE_LOAN_DOCUMENT_STORAGE_SECRET_HEX===documentSecret &&
        env.PAISARULE_LOAN_DOCUMENT_MAX_BYTES===rawDocumentLimit;

    if(documentReleased()){

        const {createLoanDocumentAuthenticatedTransaction}=require("./paisaruleLoanDocumentAuthenticatedTransaction.D521.cjs");
        const {createLoanDocumentStorageClient}=require("./paisaruleLoanDocumentStorageClient.D521.cjs");
        const {createLoanDocumentStorageCoordinator}=require("./paisaruleLoanDocumentStorageCoordinator.D521.cjs");

        const policy=Object.freeze({maxFileBytes});

        const documentTransaction=createLoanDocumentAuthenticatedTransaction({
            pool,
            assertDatabaseIdentity,
            authorizeOperation:createLoanProductionPolicy(env),
            isReleased:documentReleased,
            policy,
            async authorizeDocumentWrite(client,scope,operation){
                return documentReleased() &&
                    scope?.role==="OWNER" &&
                    ["RESERVE_AND_CLAIM",
                     "MARK_RECONCILIATION",
                     "CONFIRM_STORED_ORIGINAL"].includes(operation);
            }
        });

        const storage=createLoanDocumentStorageClient({
            origin:"https://paisarule.com",
            secret:documentSecret,
            policy,
            isReleased:documentReleased
        });

        documentReadRuntime=require(
            "./paisaruleLoanDocumentReadRuntime.D521.cjs"
        ).createLoanDocumentReadRuntime({
            pool,
            assertDatabaseIdentity,
            authorizeOperation:createLoanProductionPolicy(env),
            storage,
            policy,
            isReleased:documentReleased
        });

        documentRuntime=createLoanDocumentStorageCoordinator({
            transaction:documentTransaction,
            storage,
            policy,
            isReleased:documentReleased
        });
    }

    const handler=createLoanSignedRequestHandler({
        documentReadRuntime,
        documentRuntime,

        finalRuntime,

        gateway,

        transaction,

        isReleased
    });

    const handle=createLoanDraftNodeHttp({

        handleSignedRequest:handler,

        isReleased
    });

    return Object.freeze({

        enabled:true,
        documentRuntime,
        handle
    });
}

module.exports=Object.freeze({

    productionIdentityMatches,

    releaseAllowed,

    independentSecret,

    createLoanProductionPolicy,

    createLoanProductionBinding
});