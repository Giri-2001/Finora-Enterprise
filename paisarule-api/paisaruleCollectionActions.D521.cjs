
"use strict";

const {
    persistCollectionInTransaction,
    requestHash
}=require(
    "./paisaruleCollectionCommitRepository.D521.cjs"
);

const {
    createCollectionIntentRepository
}=require(
    "./paisaruleCollectionIntentRepository.D521.cjs"
);

const {
    createCollectionRecoveryDispatcher
}=require(
    "./paisaruleCollectionRecoveryDispatcher.D521.cjs"
);

const {
    createServerCollectionProjector
}=require(
    "./paisaruleUnifiedCollectionProjector.D521.cjs"
);

const {
    dateOnly
}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

function check(value,message){

    if(!value){
        throw Error(message);
    }
}

function uuid(value){

    return typeof value==="string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
            .test(value);
}

function strictObject(input,fields){

    check(
        input &&
        typeof input==="object" &&
        !Array.isArray(input),
        "COLLECTION_INPUT_REQUIRED"
    );

    const keys=Object.keys(input);

    check(
        keys.length===fields.length &&
        keys.every(key=>fields.includes(key)) &&
        fields.every(key=>
            Object.prototype.hasOwnProperty.call(
                input,key
            )
        ),
        "COLLECTION_INPUT_FIELDS_INVALID"
    );
}

function money(value){

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "COLLECTION_AMOUNT_INVALID"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "COLLECTION_AMOUNT_PRECISION_INVALID"
    );

    return value;
}

const {validatePaymentDetails}=require("./paisaruleCollectionPaymentDetails.D521.cjs");

function validateSaveInput(input){

    strictObject(input,[

        "requestId",
        "loanId",
        "expectedRevision",
        "mode",
        "receiptDate",
        "selectedEmiNumbers",
        "cashReceived",
        "penaltyReceived",
        "discountAmount",
        "manualPrincipalAmount",
        "paymentMethod",
        "paymentReference",
        "remarks"

    ]);

    check(
        uuid(input.requestId),
        "COLLECTION_REQUEST_ID_INVALID"
    );

    check(
        typeof input.loanId==="string" &&
        input.loanId.length>0 &&
        input.loanId.length<=200,
        "COLLECTION_LOAN_ID_INVALID"
    );

    check(
        typeof input.expectedRevision==="string" &&
        /^[0-9]+$/.test(input.expectedRevision) &&
        BigInt(input.expectedRevision)>0n &&
        BigInt(input.expectedRevision)<=
            9223372036854775807n,
        "COLLECTION_REVISION_INVALID"
    );

    check(
        [
            "EMI",
            "MANUAL",
            "WAIVER",
            "PRECLOSE",
            "MATURITY"
        ].includes(input.mode),
        "COLLECTION_MODE_INVALID"
    );

    check(
        dateOnly(input.receiptDate)===
            input.receiptDate,
        "COLLECTION_DATE_FORMAT_INVALID"
    );

    const selection=input.selectedEmiNumbers;

    check(
        Array.isArray(selection) &&
        selection.length<=999 &&
        selection.every(n=>
            Number.isSafeInteger(n) && n>0
        ) &&
        new Set(selection).size===
            selection.length,
        "COLLECTION_EMI_SELECTION_INVALID"
    );

    money(input.cashReceived);
    money(input.penaltyReceived);
    money(input.discountAmount);
    money(input.manualPrincipalAmount);

    check(
        input.penaltyReceived<=input.cashReceived,
        "COLLECTION_PENALTY_EXCEEDS_CASH"
    );

    check(
        input.cashReceived>0 ||
        (
            input.mode==="WAIVER" &&
            input.discountAmount>0
        ),
        "EMPTY_COLLECTION_REJECTED"
    );

    return {

        requestId:input.requestId,
        loanId:input.loanId,
        expectedRevision:input.expectedRevision,
        mode:input.mode,
        receiptDate:input.receiptDate,
        selectedEmiNumbers:[...selection],
        cashReceived:input.cashReceived,
        penaltyReceived:input.penaltyReceived,
        discountAmount:input.discountAmount,
        manualPrincipalAmount:
            input.manualPrincipalAmount,

        ...validatePaymentDetails(input)
    };
}

function createCollectionActions({

    client,
    scope,
    authorizeWrite,
    resolveVerifiedContract,
    authorizeAcknowledge

}={}){

    check(
        client &&
        typeof client.query==="function",
        "COLLECTION_TRANSACTION_REQUIRED"
    );

    check(
        scope &&
        uuid(scope.ownerId) &&
        uuid(scope.businessId) &&
        uuid(scope.branchId),
        "COLLECTION_AUTHENTICATED_SCOPE_REQUIRED"
    );

    const ids=[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    async function verifyScope(){

        const result=await client.query(
            "SELECT "+
            "current_setting('paisarule.owner_id',true) AS owner_id,"+
            "current_setting('paisarule.business_id',true) AS business_id,"+
            "current_setting('paisarule.branch_id',true) AS branch_id"
        );

        const row=result.rows[0];

        check(
            result.rowCount===1 &&
            row.owner_id===ids[0] &&
            row.business_id===ids[1] &&
            row.branch_id===ids[2],
            "COLLECTION_TRANSACTION_SCOPE_MISMATCH"
        );
    }

    async function save(input){

        const request=validateSaveInput(input);

        await verifyScope();

        // The existing server session and
        // subscription write authority is mandatory.
        // Missing authorization fails closed.

        check(
            typeof authorizeWrite==="function",
            "COLLECTION_WRITE_AUTHORITY_REQUIRED"
        );

        const allowed=await authorizeWrite({
            client,
            scope,
            operation:"COLLECTION_SAVE"
        });

        check(
            allowed===true,
            "COLLECTION_WRITE_NOT_ALLOWED"
        );

        const financialProject=
            createServerCollectionProjector(
                resolveVerifiedContract
            );

        const project=async(
            loan,request,server
        )=>{

            const projected=await financialProject(
                loan,request,server
            );

            return {

                ...projected,

                collection:{

                    ...projected.collection,

                    ...validatePaymentDetails(
                        request
                    )
                }
            };
        };

        // Caller owns BEGIN / COMMIT / ROLLBACK.
        // Do not commit inside this action.

        const intentRepository=
            createCollectionIntentRepository({
                client,
                scope,
                validateSaveInput,
                requestHash,
                authorizeWrite
            });

        // Acquire the branch intent lock BEFORE
        // the existing financial repository locks the loan.

        await intentRepository.requirePrepared(
            request
        );

        // Existing financial engine remains authoritative.

        const result=
            await persistCollectionInTransaction(
                client,
                scope,
                request,
                project
            );

        // This transition must share the same transaction
        // as Collection INSERT and Loan UPDATE.
        // An error here must roll back all financial writes.

        await intentRepository.markCommitted(
            request,
            result.collection
        );

        return {

            alreadyCommitted:
                result.alreadyCommitted,

            collection:
                result.collection,

            ...(result.loan
                ? {loan:result.loan}
                : {})
        };
    }

    async function list(input){

        strictObject(input,[
            "page",
            "pageSize"
        ]);

        check(
            Number.isSafeInteger(input.page) &&
            input.page>=1 &&
            input.page<=100000 &&
            Number.isSafeInteger(input.pageSize) &&
            input.pageSize>=1 &&
            input.pageSize<=25,
            "COLLECTION_PAGINATION_INVALID"
        );

        await verifyScope();

        // Count and page from one SQL snapshot.

        const result=await client.query(
            "WITH scoped AS ("+
            "SELECT collection_id,created_at,collection_payload "+
            "FROM public.paisarule_collections "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3"+
            "), paged AS ("+
            "SELECT * FROM scoped "+
            "ORDER BY created_at DESC,collection_id DESC "+
            "LIMIT $4 OFFSET $5"+
            ") SELECT "+
            "(SELECT count(*)::text FROM scoped) AS total,"+
            "COALESCE((SELECT jsonb_agg(collection_payload "+
            "ORDER BY created_at DESC,collection_id DESC) "+
            "FROM paged),'[]'::jsonb) AS collections",
            [
                ...ids,
                input.pageSize,
                (input.page-1)*input.pageSize
            ]
        );

        const row=result.rows[0];

        const total=Number(row.total);

        check(
            Number.isSafeInteger(total) &&
            total>=0 &&
            Array.isArray(row.collections),
            "COLLECTION_LIST_RESULT_INVALID"
        );

        return {
            page:input.page,
            pageSize:input.pageSize,
            total,
            collections:row.collections
        };
    }

    async function recover(input){

        strictObject(input,["requestId"]);

        check(
            uuid(input.requestId),
            "COLLECTION_REQUEST_ID_INVALID"
        );

        await verifyScope();

        const result=await client.query(
            "SELECT collection_payload "+
            "FROM public.paisarule_collections "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND request_id=$4",
            [...ids,input.requestId]
        );

        check(
            result.rowCount<=1,
            "COLLECTION_RECOVERY_AMBIGUOUS"
        );

        return {
            found:result.rowCount===1,
            collection:result.rows[0]
                ?.collection_payload ?? null
        };
    }

    async function recoveryCommand(input){

        const repository=
            createCollectionIntentRepository({

                client,

                scope,

                validateSaveInput,

                requestHash,

                authorizeWrite
            });

        const dispatch=
            createCollectionRecoveryDispatcher({

                repository,

                recoverReceipt:recover,

                verifyOwner:async()=>{

                    await verifyScope();

                    return scope.role==="OWNER";
                },

                authorizeAcknowledge:

                    typeof authorizeAcknowledge===
                        "function"

                        ? ()=>authorizeAcknowledge({
                            client,
                            scope
                        })

                        : undefined
            });

        return dispatch(input);
    }

    return Object.freeze({
        save,
        list,
        recover,
        recoveryCommand
    });
}

module.exports=Object.freeze({
    validateSaveInput,
    createCollectionActions
});
